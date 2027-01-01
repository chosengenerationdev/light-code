# @chosengeneration/fire-code

## 0.194.1 (Fire Open Code 0.3.72)

- **Web chat: an answer with a code block in it no longer fails** with "Chrome returned something unexpected". The reply was taken to end at the code block's own ``` marks, so the web chat failed as an assistant as soon as it wrote code.

## 0.194.0 (Fire Open Code 0.3.71)

- **Web chat: follows the model you select on its page.** Change the model in the web chat's Chrome and Light Code's next question goes to that one, with nothing to set here. It is on until you choose a model in Settings → Agents → Web chat; pick **Follow the web chat page** there to go back to it. It holds for every chat, except one that has picked a web chat model of its own. When the page's words cannot be matched to a model, the last one is kept and the panel says why.
- **Web chat: a picker showing your organisation's own model names is recognised,** once those models are known.

## 0.193.0 (Fire Open Code 0.3.70)

- **Web chat: no more handoffs at 100k.** For a model Light Code does not know, 100k was only a guess, but chats were handed off at it and no setting raised it. Now an unknown limit is not a limit: the chat carries on until the web chat itself says it is full. **Context limit (tokens)** in Settings → Agents → Web chat sets it by hand for every model of the web chat, and a size set on the provider holds whichever of its models a chat uses.
- **Web chat: its models are found, and can be changed.** **Find models** reads the list the page loads, or opens the page's own model picker. The model is then changed in the request where the request names it, or chosen in that picker before each question where it does not. A window that already had the web chat open now follows a change made in another.
- **Web chat: the assistant can fix the setup.** **Fix with the assistant…** has it study the page, correct the setup with your approval, check it with one question and undo what does not work.

## 0.192.0 (Fire Open Code 0.3.69)

- **A scheduled prompt can send email from your Outlook,** for a status report nobody has to press Send on. Tick `outlook_send_email` on the schedule and say who it may email; saving is the approval. It writes to those addresses only, never sends the same message twice in a run, and Outlook has to be open. A chat still only drafts. The permission never travels in an exported settings file.
- **Scheduled prompts can report on alerts.** The new `alerts_now` tool gives every alert feed's colour and its alerts with their state, severity, time and what was last done.
- **The monitoring agent looks failed AutoSys jobs up again.** With AutoSys connected, an open problem's job is checked every 5 to 30 minutes and the alert dismissed once the job has run successfully since. The agent can also read a job's status, runs and log while it decides. On by default, in the feed's monitoring agent settings.

## 0.191.0 (Fire Open Code 0.3.68)

- **The context limit of every model is learned and remembered.** When a model refuses a chat as too long, its real limit is kept and used in every later chat, on any provider: for the token bar, automatic handoff and compaction, and specialists. How it counts tokens is remembered too, so a new chat's first estimate is close. If the server later reports or takes a different size, that wins. It also corrects a size you set by hand. On by default; the switch is in the opened token bar.
- **The token bar shows the right limit.** It follows the model you choose at once, says "limit not known yet" instead of a guess, and, opened, says where the limit comes from. **Forget it** there drops a learned one.
- **Fire Open Code: OpenCode is told a learned limit,** so it shortens a conversation in time instead of being refused.

## 0.190.0 (Fire Open Code 0.3.67)

- **Web chat: a full conversation starts a new one.** The web chat has a length limit too. While it drives a chat with **Hand off automatically** ticked, reaching that limit writes a handoff, starts a new chat here and a new conversation there, and carries on by itself, files included. Unticked, it stops and says what to do. The length it refused is remembered, so the next chat hands off in time.
- **Web chat: a new chat here is a new conversation there.** And when a question to the web chat meets a full conversation, a new one is started and given what this chat had already asked and been told.
- **Automatic handoff works in a long first task too,** not only once you have sent a second message, for every model. Your own words are carried over whole however many handoffs follow one another. After five in a row with nothing from you it waits.

## 0.189.0 (Fire Open Code 0.3.65)

- **Web chat: files it does not take are now sent in words.** When the web chat's page refuses an attachment, this computer reads it instead: a document goes as its text, a picture as a full description by your vision model (or your chat model, if it sees images). It works for questions to the web chat and while the web chat drives a chat, and the chat says which files went that way. Only a file that cannot be put into words is left out.

## 0.188.0 (Fire Open Code 0.3.64)

- **Agentic board report: more issues, by JQL.** In **Report…**, tick **More issues from Jira, by JQL** and write any JQL, or press a button to start from one for the chosen dates. It adds to the issues the agent completed, or is the whole report when those are unticked. A Status column is added, issues Jira has not resolved are listed as such, and copy and Excel export include them. The last JQL is remembered.
- **Alert feeds: ask the monitoring agent why, or have it check again.** An alert's new **Monitoring agent** section takes a question ("The job ran fine later - why is this still open?") and shows what Fire Code recorded beside the answer. **Check again** has the agent look at the alert, everything that came after it and what its tools show, and act on it. Also for several alerts at once, from the right-click menu.
- **Fixed: failures not cleared when the job ran fine later.** The agent now gets the failure of the same job even when many jobs share one source, or when the two alerts come from different sources; a failure the agent itself had snoozed can be cleared; a failure indexed after its success is matched; and alerts whose request failed or timed out are sent again instead of being skipped for good.
- **Fixed: the monitoring agent now really has its alert tools** and sees what people did before with the same alert. Both were lost on the way to it.
- **Fixed: the Auditor and Anti Hallucinator could miss a chat's first reply** when it came before they had finished starting. It is reviewed now.

## 0.187.0 (Fire Open Code 0.3.63)

- **Fire Open Code: mutual TLS, OAuth and token providers work.** They are in the Model list like any other; the certificate and token are added by Fire Open Code and never given to OpenCode. Providers behind certificates from Settings → Network, and gateways with a chat address of their own, work too.
- **Fire Open Code: the web chat can be OpenCode's model** (Settings → Agents → Web chat → Use it as OpenCode's model), as can GitHub Copilot while VS Code is open.
- **Asking the web chat no longer opens a blank Chrome in Fire Open Code.** It uses the web chat Chrome set up in Fire Code, and OpenCode's model can no longer drive that Chrome itself.

## 0.186.0 (Fire Open Code 0.3.62)

- **Agentic workspace: unassigned issues.** Issues on a placeholder account ("Unassigned", "Not assigned", …) are now picked up even when that account is inactive or your Jira token may not search users. When no unassigned issue is found, the board itself says why - most often they wait in a status that is not watched - with a button to watch that status too. The board also shows whose issues and which statuses it watches.

## 0.185.0 (Fire Open Code 0.3.61)

- **The web chat's "Assessing requirements", "Validating logic" lines are thinking, not the reply.** Some models write such headings and notes about their own work into the answer itself. They now go into the folded thought process, however the web chat sends them, and no longer appear in `ask_web_chat` answers.

## 0.184.0 (Fire Open Code 0.3.60)

- **Tidier chats when the web chat drives.** What the model says before each step, its thinking, and the web chat's progress notes ("Searching…") now go into the folded thought process. Replies show only the answer.
- **Different models in the web chat.** A chat it drives can pick one under the message box. Add them in Settings → Agents → Web chat: press **Capture again** with the other model selected there, or type names under **Other models to choose from**. A chosen model is now also used where the request names it in another place, and for messages sent through the chat window. Tool calls are understood in the ways different models write them.
- **Several chats can use the web chat at the same time.** Before, a second window was refused because the web chat's Chrome was already open. Now it goes through the chat that has it open, and up to four questions are answered at once, each in its own tab where it needs one. Nothing has to be released. Update every window, as an older one cannot share this way.

## 0.183.0 (Fire Open Code 0.3.59)

- **Restart agents automatically is on by default**, and is switched on by this update. An agent that stops unexpectedly is started again, at most three times in ten minutes. Switch it off in the window's Settings.
- **Your organisation's web chat as the coding assistant.** Settings → Agents → Web chat → **Use it as this chat's model**: the model behind it reads files, makes changes and runs commands with Light Code's tools, with the usual approvals. **Test as a coding assistant** checks first that it can. **Attach anything** to such a chat - pictures, PDFs, Office files - and it goes into the web chat with your message. Everything the chat works with is sent to the web chat at every step, so check that your organisation allows it.

## 0.182.0 (Fire Open Code 0.3.58)

- **Mutual TLS providers use the certificate in Settings → Network.** A provider signing in with mutual TLS and a token ignored it and looked only at its own certificate boxes, and its token request ignored the CA and "skip verification" there. Leave the boxes on the provider empty to use the Network certificate; Test Connection says which one it loaded.
- **Addresses of a gateway's own** (Settings → Providers → **Addresses**): where the model list is read and where chats are sent, when they are not the usual paths on the base URL, and which fields hold the models.
- **Set a provider up from your wiki.** Give the assistant your gateway's documentation and ask. You approve the settings and type the secrets into a password box it never sees; it then tests the certificate, sign-in, model list and a short chat, and corrects itself from what the server answers.
- **Save a provider half set up, and let the assistant finish it.** **Save unfinished** keeps what you have entered, secrets included, and lists what is still needed; nothing uses it until it is complete. **Finish with the assistant…** there, or **Fix with the assistant…** on a provider that does not work, takes your wiki page: it checks what you entered against the page and the server's answers, and changes only what is missing or wrong, with your approval.
- **A refused save keeps the form open** and says why there, instead of closing it.
- **Fixed: editing a provider no longer drops its Thinking setting.**
- **Client ID and secret as an HTTP Basic header**, for a token address that wants them there.
- **Fixed: a provider that signs in with a header lost its stored value** when it was opened and tested or saved again. If one stopped working, type its value once more.
- **Fixed: saving a provider in Settings no longer drops** extra headers, temperature and other fields written in the settings file.

## 0.181.0 (Fire Open Code 0.3.57)

- **A provider and model for one chat only.** Tick **This chat only** beside them under the message box, then choose: that chat uses its own from then on, through restarts, handoffs and new conversations in it, and your other chats keep theirs. Untick it to follow the shared choice again.
- **Picks stays as set** when a scheduled run borrows the chat, or the app restarts before the chat's first message.

## 0.180.0 (Fire Open Code 0.3.56)

- **Agentic board: a report of completed work.** **Report…** on the board lists the issues completed in a date range, the last week at first: the Jira ID, a short description the agent writes from the issue, the requestor and when it was completed. **Copy table** pastes into Excel, Word, a wiki or a mail, and **Export to Excel…** saves a workbook with links to the issues and real dates.
- **Completed issues are remembered** for the report from now on, even after their card is removed from the board or the issue comes back. Work finished earlier is included if its card is still on the board.

## 0.179.0 (Fire Open Code 0.3.55)

- **Alert feeds notify about information and all clear when you ask for them.** With **Notify** set to "Information and worse" or "All clear and worse", those alerts never sent a notification, whatever else was set. They now do, without sound unless Settings → Monitoring or the feed's **Notifications** says otherwise. To have them only counted, choose Count under the feed's **Notifications**.
- **Notify about every alert** (the monitoring settings, off at first): all alert feeds and monitors at once, information and all clear included, not only warnings and failures.
- **Alerts written late are no longer missed.** One that reached the index up to five minutes after a newer one was never shown or notified, and one dated in the future kept out those after it.
- **Send a test notification** from the monitoring settings: it shows one, or says which Windows setting stops them. Unusual characters in an alert's text no longer stop its notification.

## 0.178.0 (Fire Open Code 0.3.54)

- **Restart agents automatically** (the window's Settings, off at first). An agent that stops unexpectedly is started again by itself and carries on with what it was doing, whether or not its chat is on screen: after 3 seconds, then 15, then a minute. After three restarts in ten minutes Fire Code stops trying and says so. One you stopped, closed or put to sleep is never restarted.
- **Fire Open Code**: the same setting also starts OpenCode again when it ends with an error or its server stops. The conversation is reopened; a reply that was cut off has to be asked for again.

## 0.177.0 (Fire Open Code 0.3.53)

- **Monitoring: a success is no longer shown as a warning.** An alert feed's tile took its colour from the worst alert still open and its text from the newest alert, so a success arriving after warnings was written on an amber tile. The tile now names the alert its colour stands for, and the newest one is on its own line, **Latest**, in its own colour. An alert you hid or dismissed is no longer shown as the newest.

## 0.176.0 (Fire Open Code 0.3.52)

- **Agentic workspace: unassigned issues are picked up** when "Mine or unassigned" or "Unassigned" is chosen. Three things kept them out: an issue somebody took and then gave back stayed closed on the board; only the first 50 issues by priority were read, so a long list of your own could hide them (now 300); and an account called "Unassigned", which some Jira sites use because they allow no empty assignee, was not counted as unassigned.
- **The settings say why there are none.** Beside **The query**, the check names how many unassigned issues it finds and, when none, which statuses they are in, whether the extra JQL excludes them, or who has the issues in the watched statuses.

## 0.175.0 (Fire Open Code 0.3.51)

- **Read-only OpenSearch connections.** Tick **Read-only: for reference and querying** on a connection in Settings → Search. The assistant can search it beside your main connection - it is told each one's name and indexes - and Light Code never adds, changes or deletes anything in it: a write is refused before it is sent, whatever asked for it, and API requests to that server that would change something are refused too. Usage, team reviews, the Auditor's record and everything else Light Code keeps in OpenSearch go only to connections that are not read-only.
- **Monitoring** can read alert feeds from a read-only connection; team history, which is written, cannot be kept in one.

## 0.174.0 (Fire Open Code 0.3.50)

- **Files can be attached to the web chat.** Ask for it in plain words: up to 10 files, put into the chat page in your Chrome the way it takes them (its file picker, attach button, drop or paste), and sent once they are uploaded. The approval lists each file. For a web chat that takes no files, a file's text can go in the question instead - Word, Excel and PDF included. If the page takes no file or turns one down, nothing is sent.
- **Files go only where you allow.** An upload the page tries to make to a site other than its own or the approved backend's is stopped and named in Settings → Agents → Web chat → **Files**, for you to allow or not. **Test a file** there checks that the model can read an attached file.

## 0.173.0 (Fire Open Code 0.3.49)

- **The web chat is waited for as long as it thinks.** A high-thinking model was given up on after a minute, and the question was then sent a second time through the chat window. Light Code now starts the question and checks on it: up to 30 minutes, or what you choose in Settings → Agents → Web chat → **Wait for an answer up to** (up to 4 hours). A question that reached the web chat is never sent again.
- **An answer that came late can be read.** Tell the assistant the web chat has answered, and it reads it (`read_web_chat`) without sending anything - from the reply, or from what the web chat tab shows. A "Thinking…" that sits still on the page is no longer taken for the answer.
- **The web chat is always visible in the chat**: the question and the answer stay open, and the answer appears as it is written, with how long it has been thinking.
- **Its documents and code go straight into files.** `save_web_chat_answer` writes the answer, or one of its code blocks, exactly as written, with the usual diff to approve - the assistant no longer has to copy it out.
- **The web chat can be the expert**, or any other role: Settings → Agents → Roles. It sees only the question, and you approve the exact text each time.
- **Claude can be switched off**: untick **Use the Claude command line** in Settings → Agents. No `ask_claude`, no role, and nothing of it is started.
- **Fire Open Code** waits 90 seconds at a time, because OpenCode gives up on a tool after two minutes; the answer is then read with `read_web_chat`.

## 0.172.0 (Fire Open Code 0.3.48)

- **The Auditor is on by default**, in every project, and reviews with **the model you chat with**, following it when you change it. Settings → Project → Auditor: choose another model, **Record only** (no reviews, so no extra requests), or untick **Audit this project**. A project where it was saved as off stays off. An Auditor that was on with no model chosen used to record only; it now reviews with the chat's model unless you choose Record only.
- **On by default, the record stays on this machine.** Nothing goes to OpenSearch until you tick "Also record in my own OpenSearch index"; an Auditor you had switched on yourself keeps writing there as before. The Anti Hallucinator is unchanged: off until you switch it on.
- **A new chat keeps its strategy when you start it the moment a reply ends.** The finished chat was still being saved, and that late save removed the strategy the new chat had just stored, so it was gone after a reload. A session that had been closed could also write its old strategy back over one you had since changed or stopped.
- Fire Code's background monitoring host is not audited by default, so scheduled checks do not start costing model requests; save the Auditor as on in that codebase to include them.

## 0.171.0 (Fire Open Code 0.3.47)

- **The assistant now learns from you.** When you correct it or tell it something worth keeping ("no, we use pnpm", "I am in the payments team"), it keeps it with its new `learn` tool - for this codebase, or for everywhere (every codebase, chat and product on this computer). Nothing is asked first: each learning shows in the chat as a **Learned** line with **Undo**. Settings → Project → **Memory** lists all of it with who added each, and you can add your own to either scope. It may correct its own earlier learnings, never one you wrote.
- **Reminded at the right time.** Besides the remembered guidance in its instructions, the learnings that bear on **your message** are given with it, the ones that bear on **a step** - a command, an edit, a failure - are put in front of that step's result (so "use pnpm" reaches it just as it runs `npm install`), and **searches** get the ones matching the query. Each at most once per message, and only on a fair match. `recall` lets it search the memory itself.
- **Searched by meaning once an embedding model is set** (Settings → Search): embedded into your OpenSearch connection when there is one, else Fire Code's local Qdrant, started for it. Before that, or when the store does not answer, it is searched by words and nothing is lost - the memory files are the record. The Memory panel says where it is indexed and can switch the embedding off.

## 0.170.0 (Fire Open Code 0.3.46)

- **A new Jira issue no longer waits for a busy master chat.** When you are talking to the master chat, or its start-work form for another issue is waiting for you, the next issue is assessed in **another master chat** - "Master 2", opened in the background with the master's bolt - and its form waits for you there: the tab is marked as waiting, the board's **Decide now** opens it, and the Windows notification names it and opens it. These chats are kept and reused (one asleep is woken; at most three); one you close is not used again. A support issue is answered in the chat that assessed it.

## 0.169.0 (Fire Open Code 0.3.45)

- **Chats on one settings file no longer check Python, uv or git each time they start** (reported again). Fire Code's preparing step used to work in a folder of its own, so it never saw your codebases: each codebase's first chat still started Python to approve its tools, and every chat started git, listed uv and the environment check one by one on its start-up bar. Now Fire Code tells the preparer every codebase and branch folder on the file, and it prepares each one's own Python (its virtual environment, the packages its tools import, tools approved elsewhere) and finds git and the expert's command line once. A chat then shows one step, "Python tools: using what Fire Code prepared", and starts none of them. Package checks are remembered per module now. Each codebase's Python tools import a different set of modules, and the answers used to be kept for the exact list asked, so a check made for one codebase never helped another. Checked with a real uv and Python: a preparer, then chats on two codebases with different tools, then a second chat - none started Python, uv or git.
- **Every part of an alert folds.** Explanation, Fields, Who acted, Before and the Message each fold to a single line that says what they hold; the message takes all the height the open parts leave, and with it folded the open parts share the whole height. **Only this** (the button over a part's title, or a double-click on it) opens one part alone so it takes the whole height. Before and Fields start folded - Before was what pushed the message down - and your choice is kept for every alert. Checked in Edge's engine with a 25-entry history.

## 0.168.0 (Fire Open Code 0.3.44)

- **Export and Import work in Fire Code, Fire Open Code, JetBrains and a browser** - under Settings → Providers and in the decision model and reranker panels. There the buttons did nothing: the host has no Save or Open dialog of its own and answered every request as cancelled. Now the window asks for the file to import itself, and saves an export itself (Fire Code's Save dialog, or a download in a browser), saying where it went.
- **The vision model and speech model panels have their own Export… and Import…**, like the decision model and reranker.
- **An alert's table header keeps its colour.** A header row given a green background by the alert's own stylesheet (`th { background: green; color: white }`, the usual way mail is written) showed its white bold text on the window's background: Fire Code's own header shading outranked the alert's rule. That shading now gives way to any colour the alert sets, however it is written - a stylesheet rule, the head, the row or the cell. And a rule such as `table.data th` is judged by what it colours (the header cells), so dark mode no longer darkens that green as if it were the page. Checked in Edge's engine in both modes.
- **A group folder's number is every open alert inside it**, at every level below: its monitors, its feeds and those of every group inside it, each counted once. It counted only what the current tab, search or colour filter was showing, so on the Team or Personal tab a folder dropped all its feeds' alerts, and a search shrank every folder's count. A search that matches nothing no longer hides the folders either.

## 0.167.0 (Fire Open Code 0.3.43)

- **Pictures in the chat.** The assistant can show you a picture - a screenshot it took, a marked-up tutorial step, a skill's pictures (`show_image`, or `![caption](path)` in a reply). Pictures you attach stay visible in your sent message (it used to say "[2 image(s) attached]"), and pictures a tool returns are shown under it. Click one to see it full size. A picture is read from disk when it is drawn, under the same rules as reading a file - the workspace, the folders Light Code may read, the blocked-file list - and pictures from the web are never fetched.
- **Pictures in skills.** Settings → Skills → **Preview** shows a skill's text with its pictures in place; **Add pictures…** adds screenshots or diagrams from a file, a paste or a drop, each with a caption and a description that is written into the skill. The assistant can do the same with the new `add_skill_images` (it asks first, showing the change), and when it reads a skill that has pictures it is told which, so it can show them to you.
- **Walking Fire Code's and VS Code's screens for a tutorial** (Windows): `ui_controls` lists a window's buttons, tabs and menu items; `ui_action` presses, selects, toggles, expands, scrolls to, hovers over or clicks one by its name, so the assistant can step through the screens, screenshot each step and mark it up. Only Fire Code, Fire Open Code and VS Code windows - every other program is refused. The control's own accessibility action first; a mouse click only after the window is in front and the point is checked to belong to that control. It never types, every action asks first (Always allow is yours to give), and scheduled runs cannot use it. The helper (`fire-fs` 1.10.0) has the two new actions; `ui_controls` and `ui_action` are offered only where it does.

## 0.166.0 (Fire Open Code 0.3.42)

- **The alert's message and the tile drawer use the whole height.** Both stopped about halfway with a scroll bar: the window's last row, meant to fill it, was left empty whenever the bulk-action bar was hidden. Checked in headless Edge before and after.
- **The divider between the list and the alert can be dragged** (or moved with the arrow keys), is remembered, and a double-click puts it back.
- **Select all and Select none for alerts**, beside the count - before anything is picked.
- **Shared alert feeds reach the team.** A colleague's dashboard now says a feed was shared, by whom, with **Add…** (the team dialog opens with it ticked) and **Not now**; the team button shows how many are not added yet, and a failed read of the team's feeds is shown in that dialog. Before, they were listed only inside the team dialog.
- **Fire Open Code shares Fire Code's monitoring setup**: alert feeds, groups, monitoring settings, which monitors are approved and how each notifies - read and written in Fire Code's monitoring folder, and picked up within seconds when the other app changes them. What Fire Open Code had set up alone is added once; each keeps its own alerts and results. While Fire Code is open, Fire Open Code leaves notifications and the monitoring agent to it.
- **Select all and Select none** in Settings' export and import chooser (Settings → Providers → Share settings).
- **Export and import in the Decision model and Reranker sections themselves**: **Export…** saves just that seat's settings with the provider it uses (never its key); **Import…** takes a colleague's, and you can keep the provider from the file or use one of yours - the model name stays the one exported.
- **Chats start without checking again**: measured with a real preparation and chats on one shared folder, a chat read every skill folder six to eight times as it started (the schedule list reloaded skills on every MCP and tool change); now a couple of times at most. And what was found about uv and the environment's packages stays valid while uv's file and the packages are unchanged, instead of expiring after a day - so a chat started days after Fire Code opened does not check again. `LIGHT_CODE_STARTUP_TRACE=1` names every start-up step with its time in the log.

## 0.165.0 (Fire Open Code 0.3.41)

- **Time zones are named the same way for every country**, not from a list: Windows' region gives that country's own time zones, the one at the current offset is used, and it is named as people there write it (Hong Kong HKT, Sydney AEST/AEDT, Johannesburg SAST, Nairobi EAT, Berlin CET/CEST, London GMT/BST, ...). Names no system carries (Tokyo JST, Seoul KST, China CST, São Paulo BRT, ...) come from a short table. A laptop set to another country's time keeps that time's name.

## 0.164.0 (Fire Open Code 0.3.40)

- **Singapore, Tokyo and London times are named as people there expect**: SGT, JST, and for London GMT in winter and BST in summer (Ireland: GMT and IST). A region can now have a winter and a summer name, each matched to the offset in use, so the name follows the clock change.

## 0.163.0 (Fire Open Code 0.3.39)

- **Hong Kong time shows as HKT, not CST.** Windows has one zone, "China Standard Time", for Hong Kong and Beijing alike, and the browser reports it as Asia/Shanghai. Fire Code now names the zone from Windows' own region (Settings → Time & language → Region): Hong Kong is HKT, Singapore SGT, mainland China CST, and so on - only when that region's zone is the one in use, so a laptop set to another zone keeps that zone's name. The agent's alert tools use the same rule.

## 0.162.0 (Fire Open Code 0.3.38)

- **Groups inside groups** on the monitoring dashboard, as many levels as you need. A group's **Inside** setting puts it in another group (right-click a folder → **New group inside…**, or the + on an opened folder). An opened folder shows the folders inside it, then its own monitors and feeds; a folder's colour and counts include everything below it; the trail **Groups / Payments / Nightly** goes back to any level, and **‹**, Esc or Backspace go up one. Deleting a group moves the groups inside it up a level. A shared group inside a group kept only on your computer shows at the top level for colleagues.
- **One click opens a group's folder** (it was a double-click).

## 0.161.0 (Fire Open Code 0.3.37)

- **"The monitoring executor stopped" can be started again from the banner.** The background host that reads alert feeds and runs tool monitors was already tried again a minute after it stopped; the dashboard's banner now has **Start again** (at once, letting go of whatever was waiting for it) and **Open its log** (`monitoring\\executor.log`, which says why it stopped), and names alert feeds when you have them.

## 0.160.0 (Fire Open Code 0.3.36)

- **Alert times in your time zone**, as 12-Dec-2026 6:50 AM HKT, on every card, tile and the open alert (hover the open alert's time for the UTC it was recorded at). A time the index holds without a zone is read as UTC - before, it was read as this computer's time, which put such alerts hours off. The agent gets both, and quotes local time.
- **The Auditor records every agent's work, not only the chat's**, each under its own name: specialists and sub-agents (question, answer, every tool call with its approval and result), the monitoring agent of an alert feed (its batch, steps, tools, decisions and the decision model's confirmations), each monitor's check, monitoring explanations and triage, and the agentic workspace (Jira's queue when it changes, issues given to the agent, work orders, messages between issue chats, the setup checked before Turn On). The danger rules apply to all of them; the Anti Hallucinator still watches only the chat's own agent.
- **Choose the Auditor's index, or an alias**: Settings → Project → Auditor, under "Also record in my own OpenSearch index" - type to search the connection's indexes and aliases (aliases marked) or pick one, and choose the connection when there are several. Blank is your own `light-code-audit-<you>`. An existing alias is written through its write index, and one with none says so.

## 0.159.0 (Fire Open Code 0.3.35)

- **Switching on one settings file for every codebase no longer prepares alongside the chats.** Idle chats - including one still starting and the chat kept ready - are stopped first, Fire Code prepares, and they start again from what it found ("Waiting for Fire Code to prepare…"). Before, they were restarted before preparing began and all did the same checks at once. A chat that was working is left to finish and switches over by itself once it is idle and not on screen, instead of keeping the old settings until restarted by hand.

## 0.158.0 (Fire Open Code 0.3.34)

- **The same alert, decided one way everywhere.** Each alert is a new document, so Fire Code, the monitoring agent and its tools decide which are the same alert by one rule: a **Same alert when** field (rule id, check name, fingerprint) in the feed's mapping, or else the same source and the same title once times, dates, numbers and ids are taken out ("Disk 91% full on db1 at 03:14" and "…95%… at 04:02" are the same; "…db2" is not). **Group the same alert** in the list's grouping menu.
- **Alike by meaning** (each person's own, off by default): a feed's **meanings cache** keeps one embedding per distinct alert in a search connection you choose - a local Qdrant keeps it on this computer - so alerts worded differently are found too. Filled as alerts arrive and for the last 30 days once; it sends each distinct alert's source and title to your embedding endpoint, and says so. Never shared or exported.
- **The decision model judges "same problem"** for the closest alike alerts, and the alert's history marks each "same problem 0.91" or "different".
- **Every change the monitoring agent makes is confirmed by the decision model** when one is set up: dismissals and acknowledgements at any level (information and all clear too), snoozes, and problems dismissed as over - each asked with the alert, its history and the agent's reason; without a confident yes the alert is kept for a person. The agent also gets each alert's history up front: how often it came, what people and agents did with it, any agent decision a person reversed.
- **Alert tools** for the monitoring agent and every chat: `investigate_alert`, `alert_history`, `alert_stats` (counts over time and the trend), `alert_context` (what else fired around then, in every feed), `alert_incidents` (bursts grouped) and `alert_search`. `alert_action` acknowledges, snoozes, dismisses or restores from a chat - always asks, shows each alert, recorded in your name; never in scheduled runs.
- **Preparing no longer runs alongside every chat.** With one settings file for every codebase, chats opened or woken while Fire Code prepares now wait for it ("Waiting for Fire Code to prepare…", at most a minute and a half) and start from what it found, instead of each doing the same uv, Python and MCP checks at the same moment in the same folders - which made all of them slow and preparing look endless. Fire Code also notices a finished host even if something it started still holds its output open.
- The built-in help walks through setting up alert monitoring: what is required, what the team history, a provider, a decision model, a meanings cache (local Qdrant) and skills each add, and what works without them.

## 0.157.0 (Fire Open Code 0.3.33)

- **Dismissed for everyone, if the team wants.** A feed setting, **What colleagues do**: "A dismissal, acknowledgement or snooze by anyone applies to everyone" (off by default) applies colleagues' actions on your Fire Code as they come in, in order - a later restore undoes a dismissal. A second tick extends it to monitoring agents' decisions. Both travel with the feed.
- **Export and import monitoring.** Monitoring settings → Export and import: tick the monitoring settings, alert feeds, groups and monitors to put in a file; a colleague imports it and ticks what to take. Same-named feeds and groups are replaced (their own codebase and agent choices kept), a feed on a connection they do not have asks for theirs, and monitors join their personal skills and run once approved. No passwords, providers or tool grants travel.
- **Every alert feed is listed in Monitoring settings with Edit…**, besides the tile's right-click menu and the gear in its window.

## 0.156.0 (Fire Open Code 0.3.32)

- **Past alerts come from the alert index itself.** Opening an alert asks the feed's OpenSearch index how often the same alert (same title and source) came before, first and last, and how many alike ones did - no local Qdrant, no embedding model, nothing extra kept. The vector-store history setting is gone.
- **Who looked at an alert.** Acknowledging, snoozing, dismissing and undoing them are recorded in the team's monitoring history in OpenSearch with who did it - "Name (user id)" - when, and a comment. Dismissing asks for an optional reason. Each alert lists what was done with it and its card shows the latest, so the team sees somebody already looked.
- **Search the alerts**: a search button (Ctrl+Shift+F) in the alert window searches every alert in the index - words, severity, source, when it came - and what was done with it: the action, who, people or the monitoring agent, the comment, and when. Alerts kept here open; older ones show their message.
- **A codebase per feed** for "Ask the agent" and "Create a skill for alerts like this", set in the feed's settings.
- **Monitoring agent per feed**: switch it on to have an agent dismiss, acknowledge or keep each new alert, with a one-sentence reason shown on the alert and recorded for the team. Choose its provider and model, the levels it may decide for (information and all clear by default) and its instructions - by default it dismisses information and success messages; change them freely.
- **The monitoring agent clears problems that are over, and snoozes ones that are usual.** It is shown the same source's open problems from the last day, so when a new alert says the issue is gone it dismisses the earlier one and says which alert cleared it. It is also told how often the same alert came near this hour over the last two weeks, so one that turns up at this time most days can be snoozed for a while - even at problem levels it does not otherwise decide for, where snoozing or keeping is all it may do. Two ticks in the feed's settings, both on; the instructions can steer both. With a decision model set up, each is confirmed first: it gets the full text of both alerts (or the alert and its times day by day) with the agent's proposal and reason, and only a confident yes is acted on.
- **The monitoring agent can use tools**, with the same permissions as a scheduled run: in the feed's settings, **Tools it may use** lists every tool a scheduled run could be given, the ones your scheduled jobs may already use ticked to begin with. Ticking is the approval; nobody is asked while it runs. Tools that install code, write skills or ask a question are never offered. Each person's own - a shared feed never grants a tool.
- **A skill for the monitoring agent**: name a team skill in the feed's agent settings (for example one listing which alerts are noise and which clear themselves) and its text is given to the agent with every batch, after its instructions, so it handles the basics the way the skill says. Shared with the feed; a skill that is not here stops the agent with a message in the alert window.
- **An agent's action is recorded in its owner's name**: "Ann Lee's agent (alee)", in the place a person's name goes - with the user id, on cards and tiles too - named after whoever runs that Fire Code - so lists, cards and searches show whose agent acted, and searching for a person finds their agent's actions too. Your own agent's notes read "Your agent".
- **Each special agent exports on its own.** Share settings → Export now lists the **decision model**, the **reranker**, the **vision model** and the **speech model** as separate sections, each carrying the provider it uses (address, never its key) and its model name. So a decision model whose request format the assistant worked out on one machine can be passed on alone, and colleagues need not work it out again. On import each asks which provider holds it - the one in the file, or one of your own - and keeps the model name as exported either way.
- Fixed: importing a decision model or reranker setup never saved the provider it carried, so the seat pointed at a provider that was not there.

## 0.155.0 (Fire Open Code 0.3.31)

- **Screenshots for tutorials.** Two new tools. `screen_capture` takes a screenshot of a window (by its title), the whole screen or a region and saves it as a PNG; for a window it also records every named control - buttons, tabs, fields - and where it is, read from Windows UI Automation. `annotate_image` marks a screenshot up: a red (or any colour) box around a button, numbered steps, arrows, text callouts, darkening everything else, blurring private details, cropping - each marker placed on a control by its name, so it lands exactly. Badges and callouts go where they cover the fewest other controls. Windows only; each capture asks first; never in scheduled runs.

## 0.154.0 (Fire Open Code 0.3.30)

- **How full the search connections are**: Settings → Search → **Storage** shows, for each OpenSearch connection, the disk its nodes have - used and available, coloured green, amber (75%) or red (90%) - what its indexes take and the biggest of them, and how much the local Qdrant's folder takes with the room left on its drive. Read only; Refresh asks again.

## 0.153.0 (Fire Open Code 0.3.29)

- **When each alert came**: every card and tile shows its time (hover for the full date), and the open alert shows the date, time and how long ago.
- **Only problems wait for you.** Information (blue) and all-clear (green) alerts go under a new **Information** tab and are never acknowledged or snoozed; red, amber and purple are open until handled. The same in monitor grids: Acknowledge and row snooze are offered only for problems.
- **A snoozed or acknowledged row shows again when it says something new.** Before, a row acknowledged once stayed acknowledged whatever came into it later. Now a new status, run or message in the row is a new alert; only numbers changing (a percentage, a duration) keep it acknowledged. Acknowledgements made before this hold as they did.
- **Ten thousand alerts a day.** A feed keeps up to 50,000 alerts. The window draws the list in batches as it is scrolled, a poll sends only what changed instead of every alert, searching waits for a pause in the typing over large feeds, and the feed's file is written in the background.
- **Has this alert happened before?** Edit a feed → **Keep a history of its alerts**: each alert is recorded in a search connection - the local Qdrant Fire Code carries is offered first - with the embedding model from Settings → Search, one short entry per alert and day, kept for the days you choose. Each alert then says how often the same alert (same source and title, numbers ignored) came before, first and last, and how many alike alerts did; **Show past alerts like it** lists them. Off until switched on.
- **Share alert feeds with the team, by choice.** The dashboard's team button: tick the feeds to share - their index, field mapping, severity words, skills and notification choices go to the team's monitoring history, never your connections - and untick to take one back. Colleagues tick the shared ones they want and add them with their own connection. Nothing else under monitoring is shared.

## 0.152.0 (Fire Open Code 0.3.28)

- **Alert messages show again.** The alert window asked for the message at a `sun://` address, which WebView2 refuses inside a frame ("This content is blocked. Contact the site owner"); it now asks the way Fire Code's other frames do.
- **Tables and cell highlights in alerts.** A coloured cell or row - `bgcolor` or a background style - keeps the colour the author gave it in light and dark mode, with text that reads on it; only white or grey "paper" follows the mode. The page's own row shading and header shading never cover a cell the author coloured, white text in a coloured header row stays white, and a wide table scrolls sideways.
- **Fix display with the agent.** Under an alert that does not display properly (and on its right-click menu): say what looks wrong if you like, and the monitoring agent's model rewrites its HTML so it shows. Fire Code checks the repair still has every word and number of the recorded alert and names any it lacks; it is labelled as the agent's, **Show as recorded** switches back, and the recorded alert is never changed.
- **Groups as folders.** "By group" on the monitoring dashboard shows each group as a folder with its colour, its worst state, a bar and counts of its monitors and feeds by state, and its open alerts. Double-click (or Enter) opens it; **‹ Groups**, Esc or Backspace goes back. What is in no group has a folder too.
- **One settings file: preparing no longer crawls.** The preparer and every chat starting at the same moment each created the shared Python environment, and creating it replaces one that exists - so they kept recreating it under each other. Now one creates it and the rest wait for it. Preparing also no longer signs in to the model gateway or looks for the expert (neither is shared), stops waiting for any part after two minutes, and says which part it stopped waiting for.

## 0.151.0 (Fire Open Code 0.3.27)

- **Alerts as compact tiles.** The switch beside the filters shows the alerts as cards in a grid - colour, severity, time, title, source - with the alert opening in a panel over the grid (Esc closes it). The list beside the alert is still there.
- **Select several and act on them together**: tick the box, Ctrl+click, Shift+click a range or Ctrl+A; in tiles, once one is picked a plain click picks more. Then acknowledge, snooze, dismiss or **hide** them in one go.
- **Hide, and bring back.** Hidden alerts leave every view and count for nothing; the **Hidden** tab lists them, where **Make visible** brings back one, several or a whole group.
- **Alert messages follow light and dark mode, and look the part.** The alert's own colours are kept - a red stays red - and only made lighter or darker where they would not read (dark grey text from a white email turns light grey in dark mode); a colour the author set on its own background, like a white label on a red badge, is left alone. Headings, tables, quotes and code take Fire Code's look and accent.

## 0.150.0 (Fire Open Code 0.3.26)

- **One settings file for every codebase, checked once.** Settings → "One settings file for every codebase": choose one of your codebases' settings files and every chat in every codebase uses it. Fire Code then checks Python and uv, the shared environment, every MCP server and its tools, and skills **once, when it starts**, and every chat starts from what it found - so new chats, and chats waking from sleep, start quickly. The row says what was found (MCP servers ready, any that failed and why); **Prepare again** re-checks after a change. Off by default: each codebase keeps its own file as before.
- **Alert feeds from OpenSearch.** When another process records alerts in an OpenSearch index - the alert as HTML, a severity and a source - add it on the monitoring dashboard (**+**): choose the connection, the index and which field is which, press **Test** to see the newest alerts as they will look, and save. Fire Code reads the index on the schedule you choose (read only) and notifies about new alerts the way your monitoring settings say.
- **Map the index's fields, and say what the message is.** "Read the index" lists its fields with their types; the field mapping matches each part of an alert (time, severity, message, source, title, skill) to one, with the newest document's value beside it and suggested matches. **The message is**: detected per alert, always HTML, or always plain text (shown as text with its line breaks).
- **A window made for alerts**: the list beside the alert itself, its HTML shown as written (styles kept, no scripts, nothing loaded from the internet). Search the alerts (`source:db1`, `severity:p1`, any field, `-word` to leave out), filter by severity and source, group by source, severity or day. Acknowledge (for good or for a time), snooze (an hour, tomorrow, a week, until a date), dismiss and restore - one, several, or all from a source. Keyboard: arrows, a, d, e, /.
- **Help from the agent**: **Explain** uses the skill linked to the alert, its source or the feed - and says plainly when **no skill is associated**. Right-click → **Create a skill for alerts like this with the agent…** opens a chat that writes it with you and links it to that source. **Ask the agent** opens a chat about the alert, filled in.
- **Groups for monitors and alert feeds**: right-click any tile → Group, or the Groups button. Arrange the dashboard by group or see alerts by source. A group can be **shared with the team** through the team's monitoring history in OpenSearch.
- Setup export and import now carry alert feeds and groups.

## 0.149.0 (Fire Open Code 0.3.25)

- **No PowerShell any more.** Excel, Outlook, the Teams Enter keypress and Kerberos/NTLM (`negotiate`) requests used to run in a hidden Windows PowerShell, which some security software flagged. They now run in Light Code's own Rust helper (`fire-fs.exe`, already in the Windows package), using Windows' COM and WinHTTP directly. Everything works as before; nothing to configure. PowerShell runs only when you choose it yourself - as the shell for commands, or a `.ps1` startup script in Fire Code.

## 0.148.0 (Fire Open Code 0.3.24)

- **Acceptance tests finish sooner and pick up where they left off.** "At once" in the header runs several features at the same time, the longest first; a feature tagged `@serial` runs on its own after the others. With Python 3.12 or later, coverage uses Python's low-overhead monitoring. On main, **Run what's left** runs only the features with no result for this code, and when Fire Code closed in the middle of a run, **Finish it** runs just the ones it had not reached.
- **Tests that cannot run go to the chat's agent.** A feature that fails for a technical reason - a step with no definition, an import or a hook in environment.py failing, behave not starting - is marked "can't run" with the reason (a failed assertion or a timeout never is). When a run ends with such features, the chat's agent is asked to fix the tests only - never the application or what a scenario checks - with its changes approved by you in the chat; then those features run again, up to twice (⚙). The window shows what the agent said and names any file it changed that is not part of the tests.
- **The Light Code feature page is up to date**: asking for a Confluence page about Light Code or Fire Code now covers the decision model and **Picks**, the reranker, setting both up from your documentation, slow-reply notes, Fire Code's acceptance tests and Fire Open Code. The README says the same.

## 0.147.0 (Fire Open Code 0.3.23)

- **The assistant writes the whole request shape for the decision model and the reranker, item shapes included.** Some deployments want lists in a shape of their own - choices as `[{"value", "description"}]`, score levels as `[{"label", "description"}]`. A format can now shape each item: `{"$each": "choices", "as": {"value": "{{key}}", "description": "{{description}}"}}` (or `$object` for an object keyed per item), and yes/no, choice and score questions each offer `choices` and `score_levels` lists to shape. An answer given as a list of objects (`[{"value": ..., "probability": ...}]`) is read by name, and the fields can be named. Data only - nothing in a format runs code.

## 0.146.0 (Fire Open Code 0.3.22)

- **Export the decision model and reranker setup for the team.** Settings → Export → **Decision model and reranker** carries both, with the request format the assistant worked out, the endpoints, the model, and the provider profile each uses - including its base URL, such as your office's own address. Importing adds those providers to the colleague's own, replacing only one with the same id; the API key is entered once under Providers.
- **A slow reply says why.** When a reply takes 15 seconds or more to start, a line under it says whether Light Code's own preparation took the time (and which steps: MCP servers, Python tools, skills…) or the model's server did. Nothing has to leave the office to find out.

## 0.145.0 (Fire Open Code 0.3.21)

- **When the window freezes, Fire Code writes down why.** After 8 seconds stuck, or a window kept busy almost all of ten seconds, it saves `freezes\freeze-<time>.log` in its data folder with what it was doing, and a minidump with every thread's stack - even if you then end it from Task Manager. It tells you once the window answers again.
- **Fixed: making or closing a branch chat could freeze the window.** git ran on the window's own thread, and on a large repository that takes minutes. It runs in the background now, and the branch dialog stays open until the chat is there.
- **Decision model (D3, vllm-sr): fixed against its documentation.** A base URL without /v1 is now asked at `/v1/systemone` (then `/systemone`), a score's levels are read by number as D3 answers them, and a refusal (HTTP 400 or 422) shows the server's own words instead of the status alone.
- **The assistant can set up the decision model and the reranker from your documentation.** When a deployment expects a payload of its own, give the assistant its documentation and ask. It tries request formats (`test_decision_model_format`, `test_reranker_format` - nothing saved, the server's reply shown each time), then saves the one that works (`setup_decision_model`, `setup_reranker`). Saving always asks you, shows the format before and after, and runs the test again first. The panels say when such a format is in use, with **Forget it**.
- **Reranker under Settings → Agents too**, beside the decision model. **With only a reranker, Picks works**: it suggests the best two skills and tools for each request that score at least 0.5 (adjustable).

## 0.144.0 (Fire Open Code 0.3.20)

- **Short branch folders.** A new branch folder is named by the branch's Jira key (`PAY-1234`), or the branch name when it is short, or its last part cut to 20 characters - never the whole long branch name, which made paths long enough for Python libraries with deep folders to fail on Windows' 260-character limit. The full branch name is still shown, and its tooltip gives the folder. Existing folders keep their names.
- **Fire Open Code: the font size changes the text, not the zoom.** OpenCode sets its text in pixels and its spacing in rem; the size used to change the page's base size, which zoomed spacing and icons and left most text as it was. Now every text size and line height in OpenCode's page is scaled instead.

## 0.143.0

- **Stop stops.** Pressing Stop ends the turn within a few seconds whatever is running: an MCP server is sent a cancellation, a Python tool's worker is ended (it starts again on the next call), and a tool that still has not stopped after three seconds is left to finish in the background - the chat says so. It used to wait for the tool, which could take minutes or need a restart.
- **New chats start faster with Python tools.** Where uv is and which packages the tools lack are found once and shared by the codebase's chats, instead of two program starts in every new or woken chat; checked again whenever a package is installed or removed.
- **Agentic workspace on a JupyterHub codebase.** It needs Jira only: no Bitbucket, branch or pull request. Each started issue gets its own chat on the hub codebase, its edits are saved to the hub as they land, and it reports done with the files it changed.
- **The memory figure is everything Fire Code uses**, as Task Manager counts it: the window and its pages and the MCP keeper too, not only the chats.

## 0.142.0

- **Much lighter.** One copy of each MCP server runs for the whole window, shared by every chat and codebase that starts it the same way, instead of one per chat. Restart in any chat restarts it for all of them; one nobody uses stops after 10 minutes.
- **Nothing starts ahead of time** unless you switch it on in Settings: no spare chat for **+**, no codebases at launch. Both were on before and are off once for everyone.
- **Fixed:** the chats of a codebase did not share its checkpoints, Python environment and codebase instructions as they were meant to - each kept its own copy.
- **MCP servers that stop are shown as stopped.** A server that exited used to keep showing as connected while every call to it failed; the MCP tab now says it stopped, with Restart.

## 0.129.0

- **Agentic workspace: Close works, and no blank panel.** The board in the tab bar could not be closed, and on first enabling it showed an empty panel with no Close button. Both fixed; a board still loading says so.
- **No more "null" beside the + button.**
- **Agentic settings:** name a setup and **Share with the team** - it is kept in OpenSearch, and colleagues choose it in the same window to get the same setup with their own sign-ins. Each skill takes your own additional instructions. The kind-of-work mapping is gone: the master chat decides the kind from the issue; a strategy per kind stays.
- **Agent work chats open in Auto mode with handoff on**, and setting the strategy's contracts no longer asks for permission there.
- **Acceptance tests:** group by category (`# category: Payments / Refunds` or `@category:Payments` in a feature), your own groups (right-click a feature), folder, tag or status, on up to three levels. Clear a feature's results or all of them, including an error a run left behind. Depends on now finds step definitions kept in a module the steps folder imports and behave's `steps_dir` setting, and says why when no Python is linked. The Run button on each row shows its icon again.
- **Sub-agents show over the message box.** Once the assistant uses sub-agents, a panel lists each one: its name and model, the job it was given, the tool it is using now, steps, tokens and time. Open a row for the whole job and the start of its report.
- **Read-only skills.** Settings → Skills → Read-only skills: folders (a network share works) and indexes on any search connection - OpenSearch included, on a connection of its own if you like. Your agent uses them; nothing here changes them, and they are never sent to the team pool. An index is read now and every 30 minutes.
- **Fixed:** saving the skills folder replaced the whole skills setting, and could write every loaded folder - bucket copies included - into the list of folders to read.

## 0.128.0

- **Branch folders get your VS Code settings.** A branch folder (a branch chat in Fire Code, or Open Branch in New Window in VS Code) holds only what git tracks, so an uncommitted `.vscode` folder - settings, launch and debug configurations, tasks - was missing and had to be copied by hand. When a branch folder has no `.vscode`, the main checkout's is now copied in as the folder is opened, including branch folders made before this release. A branch folder that already has its own `.vscode` (committed, or one you made) is left alone. To switch it off, set `"branches": { "copyVscode": false }` in the settings file.

## 0.127.0

- **Choose which Python runs the acceptance tests.** The acceptance tests settings (⚙) now list every Python environment found for the chat - the chat folder's `.venv`, the main checkout's `.venv` (a branch folder usually has none, so a branch chat uses master's), Light Code's Python setting, the Python launcher's installed versions and `python` on PATH - each saying whether behave and coverage are installed in it. Click one to use it, or **Browse…** to any `python.exe`. Left on Automatic, it now also uses the venv set in Light Code's Python settings (`python.venvPath`) before falling back to the main checkout's.

## 0.126.0

- **Acceptance tests, per chat.** Right-click a chat tab → **Acceptance tests…**, or click the new pill in the tab bar ("2 failing", "3 to run", "12 passing"). A window beside the chat lists every Gherkin `.feature` file in that chat's folder with its behave result. Choose one for its scenarios as collapsible cards with their steps - feature, scenario and step each with a status, a failed scenario opened at the failing step with behave's error under it - an outline's example rows each with its own result, the **feature file with Gherkin highlighted** and a status mark beside each line, the files the result depends on, and behave's output. Run a feature, a scenario or one example row; **Run all** on main; **Run what changed** in a branch chat; Stop ends the whole process tree; a notification says how it went if you were looking elsewhere. With no feature files it says so.
- **Branch chats run only what their changes affect.** A result belongs to the code it ran against: each run records the feature file, its matching step files and what they import, behave's configuration, and - with coverage installed - every file the feature actually executed, shared libraries and code reached only at run time included (what merely loading the steps runs is left out, so one shared module does not tie every feature to every change). Main runs every feature and branch chats reuse those results wherever their code is the same, re-running only features whose files they changed - and saying which files. **Ask the agent** puts the branch's changed files and every feature's status in the chat, for what coverage cannot see: configuration, SQL, templates, data files.
- **Agentic workspace: master kept up to date.** While the workspace is on, Fire Code fetches from origin on the Jira check's rhythm and fast-forwards the codebase's own folder to `origin/<base branch>` - only when it is on that branch with no commits of its own or uncommitted changes, and the master chat is idle. Never a merge, reset or stash; otherwise the board says why it was left behind.

## 0.125.0

- **Two Confluence pages built in: one about Light Code, one about Fire Code.** Ask for a page describing either, or an onboarding page for colleagues, and it is written from Light Code's own handbook as one designed page: a short pitch, six highlights, a table of what only it does (not built in to OpenCode or Roo Code), every area in a collapsed section, and Get started with the right install steps. Built to work the same whichever model writes it. For onboarding it can add this computer's providers and connections (names, addresses and models - never a key) and what it read from the internal wiki pages you name. The whole page is shown to you before it is published. Ask "what can Light Code do" for the same overview in the chat.
- **Agentic workspace settings list the Jira statuses again.** In a new settings form, with no project chosen yet, the status lists were empty, and stayed empty when Jira would not give a project's own statuses. They now offer every Jira status until a project is chosen, the project's own after that (every status again, with the reason, if those cannot be read), and the "move to" lists refresh when Jira answers. All searchable.

## 0.124.0

- **Fire Code carries Qdrant.** qdrant.exe (1.20.3, Apache-2.0) ships in the package, so mail, codebase and document indexing can run on this computer. Settings → Search → **Local Qdrant** chooses the folder for its vector files, how long it may sit unused, and adds it as a search connection or the store mail is indexed into. Loopback only, with its own key and telemetry off; one instance shared by every chat and by Light Code in VS Code.
- **Token use per Jira issue, recorded in Jira** (agentic workspace, Fire Code). Choose a number field for the total and a text field for the detail under **Token use** in the workspace settings - each a searchable list of Jira's fields of that kind, checked by Turn On. Every request the work makes is counted for its issue: the chat, its specialists and its sub-agents, by model and by agent. When the work is reported done, a form shows the exact values, written only if you say yes: the total to the number field, and the detail as JSON to the text field - or, with OpenSearch in the project, the full record to the index `light-code-work-<project>` and its id to the text field.
- **During agentic work, the plan and a draft email no longer ask.** Once you said yes to the work, creating or updating the plan, marking progress, and opening an Outlook draft or an email on screen go ahead without another approval - you still press Send.

## 0.123.0

- **Agentic workspace: Turn On only once everything checks out.** Each change in the settings window asks the master chat to check the whole setup against Jira, Bitbucket and git - the sign-ins, project, statuses and moves, the kind field, the JQL, the base branch, both skills, the strategies and the master chat's model - and "Ready to turn on?" lists what is wrong. Turn On stays disabled until all of it passes.
- **Agentic workspace: searchable pick lists** for the project, statuses, the kind field and its values, the status moves, and the base branch (from the repository's branches, through this codebase's git) - type to filter, or type a value that is not listed.
- **Agentic workspace: up to 20 issues at once** (presets 1, 2, 3, 5, 8, or any number).
- **Agentic workspace: issues that touch the same files are settled between their chats.** Each issue chat claims the files it will change before its first edit; when another issue changes one of them the two chats agree terms (who changes what, whose pull request merges first) through Fire Code, with messages marked as coming from the other agent. Three proposals or ten messages without agreement and the board's "Shared files" section asks you to decide. Two branches changing one unclaimed file are noticed from git, and an issue can wait for another and start by itself when it is merged.
- **Agentic workspace: the skill search works.** Searching for the project or final steps skill failed with '"skills" is not something this host answers'.
- **Sub-agents.** In any chat, whenever it judges they help, the assistant can now create helpers for itself with `run_subagents` - each with one job, its own context and a model - that work at the same time and report back, so only their reports come into the chat. Their models are your choice: **the assistant picks** one per job (from the chat's own model, the role seats under Agents, and the models of the providers you tick, each shown with its context size and whether it reads images), **the same model as the chat**, or **the role seats** you set up under Agents. A sub-agent may read and search freely; when allowed, every file change and every command it makes is asked of you with its name on the prompt. Up to 8 at once (4 by default), never in a scheduled run. On by default; Settings → Agents → **Sub-agents** switches it off and sets the models.
- **The Thinking slider finds the model however its name is written.** The family is found anywhere in the name (`gw-glm-latest`, `office_qwen3.6`, `moonshotai/Kimi-K2.5`), and the version is read loosely (`5.3`, `5_3`, `5p3`; a size like `-32b` is never taken for one). A GLM or Kimi name with no version, such as `glm-latest`, now offers every step - Off / Low / High / Max - instead of only On/Off.
- **Kimi has its own levels.** K2, K2.5 and K2.6 Off/On (sent as both `thinking` and `enable_thinking`); K3 and later always think, Low / High / Max; the K2-Thinking build has nothing to adjust, so no slider.
- **Bitbucket project and repository HTTP access tokens are recognised.** Test connection said Bitbucket "did not recognize the token" for them, because its who-am-I answers nothing for a token not tied to a person; the sign-in is now confirmed from an ordinary REST call. And **Use git's sign-in instead of a token** (Settings → DevOps → Bitbucket) uses the credentials git already pushes with, asked of git without prompting and kept only in memory.
- **Outlook works with many chats open.** Every Fire Code chat and VS Code window has its own Outlook helper, and they asked Outlook all at once - it refused them as busy and the folder list came back empty. They now take turns, one Outlook request at a time on this computer; the mailbox's folder tree is walked once and shared by all of them; and a codebase's chats share one mail index, synced by one of them at a time.
- **Images and Thinking are remembered per provider and model.** What you last chose under the message box for a model is applied whenever that model is selected on that provider - in every VS Code window, every Fire Code chat and codebase (even one with its own settings file) and the Node host. A model no longer keeps a Thinking level it only carried over from the model chosen before it.

## 0.122.0

- **Agentic workspace.** Right-click a codebase → **Enable agentic workspace…** and Jira becomes its work queue: people create Jira issues for the agent, Fire Code checks the project every few minutes, and the codebase's first chat - now the **master chat** - assesses each issue against the codebase's **project skill** and asks you on a form before anything starts. The form shows what will happen (the Bitbucket branch, the Jira move) and the **strategy** to follow, preselected for the kind of work; change it, create a new one, say not now, or decline. Code work gets its own branch in Bitbucket and **its own chat tab** on that branch, which writes the tests first (asking the tester specialist when there is one), then the change, then a pull request; support questions are answered in the master chat. Comments to the requester and later status moves always ask you. The settings window checks Jira, Bitbucket and the git origin as it opens, offers the project's statuses (custom ones too), the four kinds of work - New, Enhancement, Bug fix, Support - each read from a field you choose and each with its own strategy, and two skills found by a search that understands meaning across this codebase's and the team's skills: the project skill and the **final steps** skill (deploying, or replying to the requester). A pill in the tab bar and the **board** behind it show every issue - waiting for you, in progress, queued, waiting on others, closed - and Windows tells you when one is waiting for you. The settings travel with Settings → Setup → Export.
- **The Strategy window takes the whole Fire Code window** while it is open, so a flow chart has room.
- **The Thinking slider offers each model's own levels.** Gemini, GLM and Qwen are recognised by how the model's name starts, and the slider shows the levels each actually has (from their documentation): **Gemini** 2.5 Flash Off–High (2.5 Pro without Off), 3 Pro Low/High, 3.1 Pro Low/Medium/High, Flash and Flash-Lite Minimal–High, Gemini 4 Low/Medium/High plus Extra high on Neon and Hydrogen - Gemini 3 and later always think, so they have no Off; **GLM** 4.5–5.1 Off/On, 5.2 Off/High/Max, 5.3 and later Low/High/Max (they always think); **Qwen** 3, 3.5 and 3.6 Off/Low/Medium/High, where Low and Medium cap the thinking with vLLM's thinking_token_budget, and the 2507 Thinking builds and QwQ Low/Medium/High. Claude and OpenAI's reasoning models keep Off–High; Kimi and Gemma 4 keep Off/On; **any other model now gets Off/On** too. Model default still sends nothing. A level a model does not have is sent as its nearest, and a server that refuses a level it does not know (an older vLLM takes only low, medium and high) is asked again without it and remembered, so the chat carries on at its default.

## 0.121.0

- **Every chat can use the one open web chat session.** Only one chat can hold the Chrome session that ask_web_chat uses, so the other Fire Code tabs and VS Code windows could not consult the web chat. The chat whose web chat server is connected now shares it with the rest on this PC, through a local pipe only this Windows user can use; questions are answered one at a time, and each chat still asks you to approve its exact question.
- **Sending skills to the team no longer sometimes sends them all.** When the pool's stored text could not be read back (some OpenSearch clusters refuse the read), every skill looked new. Skills are now compared with what this machine last sent, a skill missing from the pool is still sent, and the result names each skill sent and why.
- **The Thinking slider shows for GLM however its name is spelled, and for Gemma 4.** It was hidden for GLM when a gateway spelled the name differently ("GLM_5.3", "glm-latest", no version); any GLM, Qwen, Kimi or Gemma name now gets On / Off unless it plainly says an old version (Qwen 2, GLM 4, Gemma 3). Gemma 4's thinking is switched with enable_thinking, like Qwen's.
- **Speech to text.** Settings → Agents → **Speech model**: choose a model that understands speech (Whisper, Gemma 4 E2B/E4B, a Qwen Omni or Audio model). A microphone button then appears beside the attach button whenever a microphone is connected: click, speak, click again, and the words go into the message box to check and send. Optionally the chat model tidies them into a clear request first. **Test speech model** checks the model accepts audio. In Fire Code and the browser version; VS Code does not let extension panels use the microphone, so there use Windows voice typing (Win+H).

## 0.120.0

- **Sending skills to the team sends only new and changed ones.** Settings → Project → Team skills: each skill is compared with the copy already in the pool, and only those new or edited since are embedded and sent; the result says how many were already up to date. Everything is sent when the embedding model changed since the last send, or with the new **Send all again** button.

## 0.119.0

- **A Thinking slider beside the model picker.** A **Thinking** button under the message box shows the selected model's level; click it for a vertical slider - Off / Low / Medium / High, or Off / On for models that only switch thinking on or off (Qwen, GLM, Kimi K2.5) - and Model default to send nothing. Hidden automatically for models with nothing to adjust, and kept per model. Settings → Providers can correct the rule for a model ("Thinking can be adjusted").
- **The Providers form's thinking parameter now defaults to "Automatic, by model"**: enable_thinking for GLM and Qwen, thinking for Kimi, reasoning_effort for the rest. It used to always save reasoning_effort, which vLLM ignores for GLM, Kimi and Qwen - so a Thinking level set there had no effect on them.

## 0.118.0

- **Image support per model, not per provider.** An **Images** box beside the model picker under the message box says whether the selected model reads images; tick or untick it when Light Code's guess is wrong for your deployment, and it is kept for that model only - other models on the same provider are unaffected. Settings → Providers' "Supports images" box works the same way, per model. Specialists and other seats on another model use that model's own setting.
- **Fixed: GLM could answer HTTP 400 while Qwen worked.** Since 0.240.0 GLM and Kimi had their earlier reasoning sent back with each request even with Thinking not set on the profile; some servers refuse that field. It is now sent only with Thinking switched on, and if a server refuses it - or the thinking switch Light Code chose for GLM, Kimi or Qwen - the request is asked again without it and that server is remembered for the session. The log says what was refused.

## 0.117.0

- **New MCP tools and your own Python tools benefit too.** A tool call GLM, Kimi or Qwen writes into its reply as text for a tool hidden behind the dispatcher (most MCP and Python tools) is now run through `call_tool` - approved as that tool, as always - instead of being ignored. And `call_tool` accepts the other tool's arguments as JSON text, as these models often send them, instead of refusing the call.

## 0.116.0

- **GLM, Kimi and Qwen are recognised by how the model's name starts**, ignoring case: anything beginning `glm`, `kim` or `qwen` (after any `publisher/` or `gateway:` prefix) gets their tuning - so GLM 6, Qwen 4 or a `-fp8` build needs nothing listed. A name that only contains one of them (`office-qwen`) is not matched.

## 0.115.0

- **Specialists can read images.** With a vision model set, every specialist (Agent team, strategies, `ask_agent`) can use `look_at_image` - including the programmer and tester, which otherwise have no tools, when the question names an image - and the main assistant is told to put the image's path in its question. When the chat model sees images itself, attached images are saved too, so there is a path to hand on.
- **Better with self-hosted GLM, Kimi and Qwen** (vLLM or SGLang):
  - Tool calls the model wrote into its reply as text (`<tool_call>`, Kimi's markers) because the server's tool-call parser was missing are now run - only for tools offered, still approved as usual - instead of the reply just stopping. The log says the parser is probably not set.
  - Thinking on/off is sent in each model's own way (`enable_thinking` for GLM and Qwen, `thinking` for Kimi) when no style is chosen; `reasoning_effort` was ignored by vLLM for them.
  - GLM and Kimi get their reasoning back between tool calls within a turn, as their thinking modes expect.
  - The capability table knows GLM 4.6/4.7/5.x, GLM-V, Kimi K2/K2.5 and Qwen 3.5-3.9 (windows, and which read images - Qwen 3.5+ and Kimi K2.5 do).
  - A short prompt section for each family on its known slips.

## 0.114.0

- **A vision model for a chat model that cannot see images** (Settings → Agents → **Vision model**). Choose a profile and model that reads images (Qwen VL, say) while you chat with one that does not (GLM, say): you can attach screenshots again, and the chat model asks the vision model about them with the new `look_at_image` tool - as many questions as it needs, such as "transcribe the error in the red box exactly". Pictures a tool fetches (Confluence, Excel) are handled the same way instead of being dropped. **Test vision model** shows it a coloured square to prove images reach it.
- **The Anti Hallucinator checks image readings** (on by default with a vision model and the Anti Hallucinator on): when the agent is about to act on text or numbers read from a picture, the picture is looked at again; a wrong detail reaches the agent as a note. At most 3 checks a turn (configurable).
- The Auditor records every image saved, every question asked about one and every check, under "behind the scenes"; the roles report names the vision model.

## 0.113.0

- **Fixed: an agent could freeze or stop for no visible reason.** Fire Code read each agent's output line by line and stopped reading for good at the first line that was not UTF-8 - after which the agent's next writes blocked or failed. It now reads every line whatever its bytes.
- **The agent always runs on the Node Fire Code was started with.** A folder added in Settings → Environment, or a startup script, could put a different (older) `node.exe` first on the agent's PATH and silently change which Node ran it.
- **"The agent stopped" names the Node that ran it** - version and path - at the top of the message.

## 0.112.0

- **The tool and skill search index stays current, and says when it cannot.** Skill folders are watched from the start (they were watched only once the Skills tab had been opened, so a skill added by hand, synced in or written by another chat was sometimes not indexed until something else happened). Only new and changed tools and skills are embedded - one new MCP tool costs one embedding, not the whole catalogue - and several windows or chats on one codebase take turns. **If an update fails**, the chat says so above the message box with the reason, it is retried by itself (1, 5, 15 minutes, then hourly), **Try now** retries at once, Settings → Search shows the last update, and the assistant is told the index may be out of date.
- **Text size and fonts:** Settings → Appearance → **Text** - A− / A+ (or a number) for the text size, and the chat font and code font from the fonts installed on this machine (type to filter, or any name).
- **Model beside the provider** under the message box: the models that provider lists; choosing one changes that profile's model, as Settings → Providers does.
- **Fonts in Fire Code are Fire Code's:** set in any chat's Appearance tab, every chat follows, and no codebase's settings file is changed.

## 0.111.0

- **Fixed: HTTP MCP servers in Fire Code and the Node host** failed with "Streamable HTTP failed: fetch failed ... SSE also failed" while the same server worked in VS Code. The Node host's request wrapper dropped Light Code's own fetch, so the MCP connection fell back to Node's bare fetch - without the Windows certificate store, the certificates from Settings → Network, or the proxy. It now goes out exactly as it does in VS Code, and a failure names the real reason (an untrusted certificate, a refused or reset connection, a name that does not resolve) instead of "fetch failed".
- **Reranker: Address.** Choose **The base URL itself** to send to the profile's base URL with nothing added - for a gateway that gives the reranker its own full address. Automatic now also tries `/score`, the usual paths on the base URL as typed, and the base URL itself, last; a failed Test reranker lists every full address it tried and what each answered.

## 0.110.0

- **Choose the provider, then the model, for every seat:** each specialist role, the decision model, the reranker, the Auditor, the Anti Hallucinator and suggestions while typing now have **Its model** under the provider - from that provider's own list, loaded by itself, or typed. One provider profile serves every seat; no more one profile per model. A seat with no model chosen works as before.
- **The provider form loads its model list by itself** - when it opens on a saved profile, when a preset fills in the address, and after the address or key changes - and the dropdown is always there, saying what it is waiting for. Refresh is only for a list that changed.
- **Suggestions while typing moved to Settings → Project** (from Appearance), with the model chosen the same two-step way.
- **Fixed:** saving the Auditor / Anti Hallucinator settings reset the Memory switch. Suggestions show the gateway's whole error, and for a 404 that the model name is not available to the key.

## 0.109.0

- **The Auditor tells you what happened behind the scenes:** Report on this chat (and read_audit_log with action "roles") now goes request by request through everything Light Code did - each decision model choice with its probability, each reranker run (which search, what it put first with scores, what it set aside, or that it failed and the search kept its order), the memory kept, selected or used, specialists consulted, retried requests, compaction, denials, alerts and notes - so you can check it went the way you wanted.
- **Model for suggestions:** suggestions while typing can use a small, fast model of their own (Settings → Project), and the panel says why the last one did not appear. Reported: a large Gemini model never started answering within the time limit.

## 0.108.0

- **Memory as it grows:** past about 6,000 characters (40 entries), each request is given the remembered points that bear on it - by the reranker when one is set up - however old they are; the agent is told how many others there are. Up to 500 are kept, and an entry you added is never removed to make room.
- **The Anti Hallucinator always has the memory:** it is sent first to every new Anti Hallucinator process - after a handoff, a crash or a restart - not only when it changes.
- **Fixed: suggestions while typing with a Gemini model** (2.5 and later think by default): asked with thinkingBudget 0, and given 12 seconds.

## 0.107.0

- **Fixed: HTTP MCP servers and "unable to verify the first certificate" in Fire Code.** HTTP servers now go out through Light Code's own connection, which trusts the Windows certificate store and Settings → Network's certificate - as VS Code did. Each HTTP server can also have its own **CA certificate** file and a **Don't verify this server's certificate** option (with a plain warning). Also fixed: a connection told not to verify a certificate could share a connection that verifies, and the other way round.
- **Fixed: suggestions while typing did not appear with a thinking model** (such as Qwen3): it spent the whole time limit thinking. The suggestion now asks it not to think, and asks again without that option if the gateway refuses it.
- **DataFrames and complex objects in a debug session:** read_debug_session can open a variable up (its columns, attributes or items, a few levels deep, running nothing), and the new evaluate_in_debug_session evaluates an expression where the program stopped (df.head(50).to_string()) - it asks first, showing the exact expression. From Fire Code too, through VS Code.
- **Agents no longer stop on a passing search failure:** an embedding request that fails ("invalid request ... model not allowed") is asked again twice, and if it still fails, codebase and team skills search tell the agent how to carry on instead.
- **Memory:** Settings → Project → Memory. The Anti Hallucinator keeps the lasting corrections and guidance you give, every chat on the codebase is given them, and the Anti Hallucinator redirects the agent when it is about to go against one. Every entry can be edited or removed, and you can add your own.
- **Who worked on a task:** Report on this chat (Auditor panel), or read_audit_log with action "roles" - the main agent's model and mode, every specialist consulted with its model, time and failures, the decision model, the reranker and the reviewers.

## 0.106.0

- **A reranker** (such as BAAI's bge-reranker-v2-m3): add it under Providers as an OpenAI-compatible profile and choose it in Settings → Search → **Reranker**. It reads each thing a search found together with the question and puts the most relevant first, setting aside what does not fit. Used for:
  - **finding tools and skills** (search_docs) - and with no vector index, it ranks every tool and skill itself, in place of the word match;
  - **team skills search** and **codebase search** - more candidates are fetched and reordered, each result showing its relevance;
  - **with a decision model**, the per-chat skill and tool picks: the reranker narrows to the best ten and the decision model chooses among them.
- It finds the server's reranking path by itself (/v1/rerank, /rerank, TEI's /rerank, /v1/score - a base URL ending in /v1 is fine) and remembers it; **Test reranker** shows the order, the scores and where it answered. If it is slow or fails, a search keeps its own order and says so.

## 0.105.0

- **Which Chrome** (Settings → Agents → Web chat, once a server is chosen): **Your own Chrome** - the one you have open and are signed in to, which VS Code and Fire Code can share; it needs Chrome 144 or newer with remote debugging switched on once at chrome://inspect/#remote-debugging - or **A Chrome it starts** - a Chrome with its own profile where you sign in to the web chat once; one app at a time. Switching it rewrites that server's entry and restarts it.
- "Could not connect to Chrome ... DevToolsActivePort" now says what to do. It appeared once --autoConnect really took effect: before, options typed on one line were ignored and the server quietly started a Chrome of its own.
- **Fix it for me** no longer adds --autoConnect; which Chrome to use is your choice above.

## 0.104.0

- **Fixed for good: "cannot be used yet - its arguments must include --no-usage-statistics" with the options already there.** Options typed on one line under Arguments (or the whole command line typed into Command) are now split into separate arguments when the server starts, and the web chat reads them the same way - so what you typed works as you meant it, for any MCP server. A line with quotes or a backslash (a path with a space) is still passed exactly as typed. Checked with chrome-devtools-mcp's own option parser.
- **Fix it for me**: when the web chat says a Chrome DevTools server cannot be used yet, one button adds what is missing to that server's entry (each option on its own line, --autoConnect when it names no Chrome, npx pinned to the tested version) and restarts it.

## 0.103.0

- **Fixed: the web chat answered with a run of words like "chat_idprogresscompletionfinish".** The answer was read from the field that labels each event of the reply, because joined together those labels were longer than the short real answer. Such a field is never taken now, a chat's id ranks below ordinary words, and a capture saved earlier is read afresh - no need to capture again.
- **Fixed: Chrome DevTools options typed on one line were ignored.** Under Arguments each line is one argument, so a line such as "--autoConnect --no-usage-statistics --no-performance-crux" reached the server as one unknown option: it started a Chrome of its own (reported as "The browser is already running ... Use --isolated") and usage reporting stayed on. The web chat now refuses such a server and says to put each option on its own line, and the MCP form warns about it for any server. An earlier release had accepted one line - wrongly.
- "The browser is already running" now comes with what to do: give the server --autoConnect, on its own line, so every copy uses your own Chrome.
- **Test both ways** also shows what the reply was made of (its fields and sizes, never its text), to send if an answer still looks wrong.

## 0.102.0

- **The web chat works when its backend is on another site** (for example an api. address). Once you approve that address, questions go to it **directly** from inside the chat page, signed in as you - only that address. If the direct request is refused, Light Code falls back to the **chat window**: it types the question into the chat and sends it, as you would, and reads the answer from the page's own reply from the address you approved (or off the screen, and says so). A conversation id in the address may change; nothing else may.
- **Test both ways** (Settings → Agents → Web chat, beside Capture again) asks the web chat one short question directly and once through the chat window, and shows which works and how long each took.
- Tested end to end against the real chrome-devtools-mcp and Chrome, with the backend on another site.

## 0.101.0

- **Fixed: Capture in the web chat failed with "pageId: expected number"** on current chrome-devtools-mcp (1.x). The tab's id is now passed, an open web chat tab is recognised from Chrome's list (it was never found, so a new tab opened each time), and a reply that mentions the test phrase is read correctly. Tested end to end against the real chrome-devtools-mcp 1.13.0 and Chrome. A capture error now shows at once instead of the panel waiting.

## 0.100.0

- **The web chat works with internal sites on any address range.** The rule that refused a web chat (or npx's registry) resolving to a public-looking IP is removed - some organisations' internal sites resolve to ranges that look public. The backend address you approve stays the only one used; the panel shows where npx downloads from.

## 0.99.0

- **Fixed: the web chat panel said the Chrome server's flags were missing when they were there**, if the arguments were typed on one line or in the Command box. The command line is now read the way Windows reads it.

## 0.98.0

- **Fixed: the Node host and Fire Code had no personal folder**, so the Web chat panel did not appear and "only me" skills and tools were not available there. Both work now.

## 0.97.0

- **Choose which Chrome DevTools MCP server belongs to the web chat** (Settings → Agents → Web chat). Only that one is used for it and hidden from the assistant - its tools are replaced by `ask_web_chat` - and any other Chrome server you already use is left exactly as it is.

## 0.96.0

- **The web chat's Chrome DevTools MCP server may run through npx** when npm downloads from your organisation's registry (checked: it must be inside the network) and the version is pinned (e.g. `chrome-devtools-mcp@1.13.0`, not `@latest`).

## 0.95.0

- **Consult your organisation's web chat (such as Gemini) with `ask_web_chat`**, through your own Chrome and its Chrome DevTools MCP server. Set up once in Settings → Agents → Web chat: Light Code captures the chat's own request when you send a test phrase, and you approve the backend address it found - only that address is used afterwards. It cannot go outside your network: the request runs inside the chat page to that address only, the chat's address must be inside the network, the Chrome server must be a local install with its reporting to Google off, and the assistant never gets Chrome's own tools. Every consultation shows you the exact text first.

## 0.94.0

- **Choose what the decision model picks, per chat**: **Picks** beside the mode picker - off, skills, tools, or skills & tools. Skills only is often enough (a good skill names its tools) and is quicker. The chat keeps the choice, and so does a new chat started from it. It now also reads the two messages before your request, so a follow-up like "now do the same for production" is understood.
- **Fire Code monitoring triage** now sees the alerts themselves (the first ten, with their rows), not only the headline.
- **The startup bar shows short folder names** instead of whole temp paths; hover for the full path.

## 0.93.0

- **D3 is asked the way it is built to be asked.** D3 answers on its own decision API (`/v1/systemone`), not chat completions; Light Code now uses it, with a probability for every option. If your gateway puts D3 at another path, type it in Settings → Agents → Decision model → **Endpoint**; blank tries `/systemone` and falls back to chat completions for other decision models.
- **The decision model picks the skill and the tool too**, in any mode: switch it on for a chat with **Skills & tools** beside the mode picker; the chat keeps it, and so does a new chat started from it (+, a handoff, a new Fire Code tab). Before each reply it suggests the skill to read and the tool to use, as advice added to your message - at most 4 seconds, usually much less.
- **Fixed: a specialist could forget what it had been told earlier in the same reply** when another part of Light Code looked up the tool list at that moment; it now keeps its context.
- **More from a decision model**, each with its own switch: a first pass for the Anti Hallucinator (steps it is sure of are reviewed with the next one, never skipped), **decision steps** in the Strategy window (it picks which connector to follow), hand-over scores against a connector's contract, suggestions of a better-fitting specialist in Agent team, telling when a rewritten plan is new work, and (Fire Code) announcing monitoring alerts louder or quieter by whether they need you now - never quieter for red.
- Help updated throughout for the recent changes.
- The Rust helper (fire-fs 1.5.0) lets the Anti Hallucinator hold a step the decision model was sure of until the next review.

## 0.92.0

- **Decision models (such as D3 from vLLM Semantic Router).** Set one up under Providers as an OpenAI-compatible profile and choose it in Settings → Agents → Decision model. In Agent team mode it then sends each message to the specialist it picks, when it is sure enough (0.75 by default); a note above the message box says where it went, with **Answer it yourself** to take it back. It also judges strategy loop conditions (0.8 by default). **Test decision model** shows what your endpoint returns and what was read from it. With no decision model chosen, nothing changes.

## 0.91.0

- **Skills and Python tools load much faster** - the folders kept in step with a bucket especially. They are read in one go, in parallel (by the Rust helper where there is one, otherwise by Node), and a file that has not changed since the last load is not read again.
- **Suggestions while typing** (Settings → Appearance, off unless turned on). The chat's model suggests the rest of what you are typing, in grey: Tab takes the next word; Ctrl+Space, or Right arrow at the end, takes all of it; Esc hides it.
- **AutoSys dependencies and predecessors find conditions wherever the server puts them** - any spelling, one level down, or in raw JIL text. When a job shows none, the answer lists the fields the server returned, so a server that leaves the condition out is no longer reported as "no dependencies".
- The Rust helper (fire-fs 1.4.0) gains `library`: every skill and tool file in a set of folders in one call.

## 0.90.0

- **More AutoSys tools.** `autosys_run_stats`: how long a job usually runs (typical, average, fastest, slowest) and, for a job running now, an ETA in local time with the likely latest finish and a warning when it is running longer than usual. `autosys_usual_start`: when a job normally starts - from its run history, and for a job started by a dependency, worked out from its predecessors' definitions and run times. `autosys_predecessors`: every predecessor of a job, all the way up to the topmost jobs, with each one's status and whether its condition is met.

## 0.89.0

- **"+" keeps the strategy.** A new chat started from a chat that uses a strategy - "+", New chat, or a new Fire Code tab - now uses the same strategy, its loops starting fresh; pick another or press Stop using to change it. A chat with no strategy still gives a new chat with none.
- **Fewer slow starts.** Each chat's agent now starts with more background threads for file reads, so one slow network share or drive can no longer hold up every other file the chat reads (the likely cause of skills and Python tools taking minutes to load).
- **A slow start no longer holds up your first message for minutes.** A message sent while the chat is still getting ready waits at most 20 seconds for skills and 45 for tools, then is answered with what has loaded; the rest is there for the next message.
- **The startup bar says which step is slow** - the skills or tools folder being read, or the Python step under way - and the log names every step that took more than two seconds.

## 0.88.0

- **Custom roles work with `ask_agent` and in strategies.** A role made in Settings → Agents was refused as "no such role" however it was assigned. It is now found by its id or its name, and the strategy tells the agent the id to use beside a custom role's name.
- **Following a strategy no longer fills up the main chat.** Each specialist already works in its own process with its own memory; now the hand-over between steps goes directly from one specialist to the next, and the main chat receives only each specialist's short summary. The full answers stay in the strategy record, readable with `strategy_history`.
- **A bar over the message box says what a chat is getting ready** when it starts or wakes up - each MCP server still starting, Python tools, skills, the model gateway's sign-in - with how long each has taken so far.
- **Hand off automatically**, beside Compact automatically under the token bar: when a chat reaches its context limit, the assistant writes a handoff and a new chat starts from it and carries on by itself. The old chat stays in History.
- **No step limit** (Settings → Approvals): let the agent run until it finishes, you press Stop, or it fails the same way three times in a row - with the Anti Hallucinator on, it is watched and steered as it goes. Scheduled runs keep their limit.

## 0.87.0

- **A strategy stays with its chat.** Each chat keeps its own strategy, or none - a new chat starts with none. It now comes back whenever the chat does: after the window reloads, when a Fire Code chat wakes from sleep or restarts after a crash (before, only reopening a chat from History brought the strategy and the plan back), and even when it was chosen before the first message was sent. A handoff still carries it into the new chat.
- **Every new topic follows the strategy.** The agent is told the strategy applies to each request in the chat, not only the first, and proposes a new plan through it for a new topic; that topic's back-and-forth loops start with their full number of rounds instead of finding the last topic's rounds used up.

## 0.86.0

- **Pull and Commit on a JupyterHub codebase no longer say "Open the codebase first"** while a chat of it is working. Git on the hub was asked only of the codebase's first chat, whose page is unloaded after a few idle minutes when another chat is on screen - until a restart loaded every page again. Now any chat of the codebase answers, an unloaded page is loaded again to answer, and a sleeping codebase is woken for the button. "Write with agent" in the commit dialog likewise.
- **Strategy: connect boxes, and a new kind of box.** A box in the Strategy window is now one step of the flow: connect it like a step - from its own dot on the right edge, or with Connect to... when it is selected - to a step or another box, and connect steps and boxes into it. What leads out of a box is followed only once every step inside has answered; what leads in is given to every step inside. Besides the parallel box there is **Add a box**, for a group of steps done one after another (in the order of the connectors between them, else as drawn); either kind can be switched on the right. A back-and-forth still joins two steps.
- **Instructions for each step take `@` files.** The instructions box of a strategy step is larger and works like the message box: type `@` to pick a workspace file or folder, and its contents are attached each time that specialist is asked, with the same confinement and deny list as in the chat. The files named are listed under the box. Left empty, the main agent still decides what to ask that step.
- **Chats start answering sooner after a crash or a restart.** Every chat remembers what each MCP server offered, in one file shared by the codebase's chats, so a newly started chat offers those tools at once and replies without waiting for every server to start; a server keeps starting in the background and a call to one of its tools waits for it. A server with nothing remembered is waited for at most 45 seconds. Each MCP server is also started once per chat now: a message sent while the servers were still starting used to start each of them a second time. The agent log names whatever is slow to start with a `[startup]` line.

## 0.85.0

- **Export and import your setup** (Settings → Setup). Export saves every codebase with its open chats by name, and optionally each codebase's Light Code settings, to one file; Import on another computer lists them, lets you point each codebase at its folder there, keeps JupyterHub codebases on their hub (asking for the token, or using a saved credential with the same name), and adds the ones you tick with their chats. No password or token is in the file; conversations stay where they were.
- **`@` finds folders by name.** Typing `@reports` now offers the `reports/` folder and the files in it, even when no file name contains the word; choosing a folder keeps the picker open inside it, and typing a path such as `@src/reports/` searches inside that folder.
- **Holds on through a slow or unreliable network.** A connection to the model gets a minute to come up instead of ten seconds, and a reset connection, a slow name lookup or a timeout is now tried again by itself ("Retrying in Ns", with the reason). Before, these errors were reworded in a way that hid what they were, so none of them was ever retried and the reply failed at once.
- **Waits longer for a slow gateway to start answering**: 150 seconds instead of 45, which failed on a slow office network while other clients got through.
- **The first reply of a chat comes sooner.** Python tools, skills, the gateway sign-in and its connection are prepared as soon as the chat opens, while you type, and the first message no longer waits for them one after another. The search tool's list of indexes is kept for five minutes instead of being fetched on every message.

## 0.84.0

- **After the agent crashes, Restart carries on with the task.** The turn it was cut off in continues by itself - no need to type "continue" - and the agent checks whether its last step already took effect before repeating it. Only after a crash, and not more than three times in a row.
- **Charts and pivot tables in Excel.** `excel_chart` creates, changes, lists and deletes charts from data in a sheet - column, bar, line, pie, doughnut, area, scatter, bubble, radar, and on Excel 2016 or later histogram, pareto, waterfall, treemap, sunburst, box-and-whisker and funnel - with titles, axis titles, legend, data labels, number format, and combo charts (series of different types, a secondary axis). It can take a picture of a chart so the assistant checks it shows what you asked, and reports which cells each series plots. `excel_pivot_table` builds pivot tables from column headings - rows, columns, filters, values (sum, count, average, max, min and more, or as a percentage of the total, row or column) - on a new sheet, optionally with a pivot chart, and returns the numbers; it also reads, refreshes and deletes them. The approval shows the data's headings and flags any name that is not one. Both ask every time and leave the workbook unsaved.
- **A Files button in the chat header** lists the files in the folder the agent works in, newest first - made for folders of reports and workbooks with no git. "This chat" shows what this conversation made or changed (with the tool and the reason it gave), each row says the kind, size, when it changed and a line about its content, and opening a row shows more (line counts, a workbook's sheets, the start of its text) with Open, Show in folder and Mention in message.
- **The assistant can set up DevOps connections for you** (`devops_setup`): Confluence, Jira, Bitbucket, Jenkins and AutoSys. It gathers the settings, you approve them, then a password box takes the token or password straight to secure storage - the assistant never sees it. It builds technical values itself, such as the `Basic <base64 of user:password>` sign-in an AutoSys API gateway forwards, saves exactly as Settings → DevOps does, and runs Test connection. Forms can now have password fields, whose values are never given to the assistant.

## 0.83.0

- **Choosing a Gemini model works.** The model list loads as soon as a base URL and key are entered, with no model chosen first; every page of Google's catalogue is read (newer models such as Gemini 4 were past the first page), and only models that can chat are listed. If the list cannot load, the reason is shown under the dropdown instead of in the chat, and the dropdown no longer sits on "Loading…". Test Connection shows its reason in its own result the same way.
- **Gemini no longer refuses a tool schema over `propertyNames`.** The schema cleanup for Gemini (used by GitHub Copilot models and the specialists' Rust process) now keeps only the keywords Gemini accepts, instead of removing a list of known-bad ones.
- **Spent API credit is reported at once.** Gemini answers "prepayment credits are depleted" with HTTP 402 and RESOURCE_EXHAUSTED; that was retried three times as if it were an overload. A 402 or a billing message is now shown straight away.

## 0.82.0

- **Tables, charts and diagrams stay compact in a wide window.** Tables are as wide as their content instead of the whole reply, and a chart or diagram that asks for no size is drawn at most "large" (680 pixels) instead of full width - so in Fire Code they no longer stretch across the screen, while the text beside them still uses the full width. Nothing changes in VS Code's narrow panel.
- **A tab opened for another agent's request archives itself once it has answered** (it stays in History), unless it stopped to ask you something, failed, or is the tab you are looking at.

## 0.81.0

- **Agents can ask each other across codebases** (in Fire Code). With `ask_codebase_agent`, a codebase's agent asks another codebase's agent for help or to do something there - you approve it, seeing the exact request. Fire Code opens a new tab on that codebase without switching to it; that agent works on the request with its own tools and asks for its own approvals in its tab, and its answer comes back to the first agent. Chains stop three asks deep.
- **Another codebase's JupyterHub libraries**: `hub_inspect` and `hub_run` take `hub`, so the agent can see what is installed on another codebase's server (a named server included), read a function's signature or source, or run code there - in a kernel of its own, approved each time.

## 0.80.0

- **JupyterHub connections recover by themselves.** A dropped kernel connection reconnects to the same kernel, so its variables survive; a run cut off mid-way finishes from what the hub kept; a connection that went silent is noticed; every hub call has a time limit; and a hub server stopped by idle culling is started again. No agent restart needed.
- **Monitoring "Start a chat" carries the alert.** The message box opened empty when the new chat's agent was still starting; the alert, its facts and the explanation now arrive once the chat is ready.
- **Ready for Gemini through an OpenAI-compatible gateway** (Gemini 3, 4 and later; nothing changes for Qwen or any other model on the same wire). Thought signatures are kept and sent back with every tool call - Gemini refuses the next request without them - including in chats reopened from History. Tool schemas are sent in the form Gemini accepts, with limits and defaults kept in the descriptions and free-form objects (such as `call_tool`'s arguments) offered as JSON text and turned back for the tool. Tool calls are kept however Gemini ends its stream, its thoughts are shown when Thinking is on, and a few lines of guidance cover its habits with tools. Every tool parameter now has a description.
- **A tool call is no longer lost when a stream ends without saying "tool_calls"**, and when a model sends several calls at once it is told which ones did not run.
- **A new chat with a handoff carries on by itself**: its first turn starts at once, with nothing to send.

## 0.79.0

- **When the agent stops, Fire Code says why and keeps the evidence.** The stopped chat names the exit code in words (out of memory, a native crash, ended from outside such as antivirus) and keeps that run's log as `crashes/host-<date>.log` in the chat's data folder, which a Restart never overwrites - before, a restart moved the crash's log aside and the next one overwrote it. The agent writes a Node crash report on an out-of-memory stop, its memory every ten minutes with a warning near the limit, and how it exited.
- **A search connection's type now has to match its server.** Test connection speaks the type the connection is set to (it used to test everything as OpenSearch), each connection in Settings → Search shows its type, and indexing into the wrong kind of server says so - "answers like OpenSearch, but this connection's type is Qdrant" - instead of only "Could not read collection ... (HTTP 400)", which read like a bad index name.
- **Skill warnings are logged once**, when they change, not again on every reload after a bucket sync.

## 0.78.0

- **Checked contracts.** A connector's **Required items** (one per line) are checked after every hand-over: the specialist is told the format, and Light Code asks it again - twice at most - for any it left out before anything moves on. The main agent is told if a hand-over is still incomplete; the exchange log marks each contract kept or what was missing. **The agent proposes contracts** for connectors without one (`set_strategy_contracts`), and you approve each change.
- **Help is up to date**: checked contracts and agent-proposed contracts, editable observer instructions, the Rust helper in the Windows Node host and its two agent modes, and the Settings tabs as they are now (Team reviews, Add-ons, Strategy beside the mode picker).

## 0.77.0

- **A chat reopened from history keeps its strategy and its plan.** Both were dropped when a chat was read back from disk, so after reopening one the agent no longer followed either. **The record of what passed between specialists holds what the main agent asked**, not the specialists' own instructions, so it no longer reaches the main agent's context. A strategy is now tested end to end against a running host - set, followed, its rounds counted and the last refused, recorded, explained, and reopened - with specialists in the host and in their own Rust processes.

## 0.76.0

- **The agent now knows the strategy in every mode**, from your next message: it was given only in Agent team mode, so with Auto selected it was never told. The Strategy button shows in every mode once a specialist is assigned. **Fixed: a scheduled run removed the chat's plan and strategy** - it put the conversation back afterwards but not those two. **New chat with handoff keeps the strategy.** The window lists every contract when nothing is selected.

## 0.75.0

- **"Start a chat" from a monitoring alert carries the alert again.** The new chat's box was empty: the text was sent to the page in a shape it did not read. It now holds the alert, its history pointer and the dashboard's explanation, ready to send.
- **Agent team mode no longer needs the expert**: any assigned specialist enables it.
- **Help knows strategies**: ask Light Code how to draw one, connect steps, set a back-and-forth, use a parallel box or see what the specialists agreed (`light_code_help`, topic Strategy).
- **Connecting steps is easier to find.** Select a step and press **Connect to…**, then click the step it should lead to (connect them again the other way for a back-and-forth). Dragging from the dot still works. An empty chart lists the steps to follow.

## 0.74.0

- **Code mode is gone; Auto is the default.** Auto has the same tools; a chat or setting that used Code opens as Auto.
- **Strategy** (Agent team mode, beside the mode picker): draw how the main agent uses its specialists - click a role to add it as a step, drag to arrange, drag from a step's dot to another to connect them. A two-way connector is a back-and-forth (the programmer works, the tester checks, and back) that repeats until a condition you write is met, or at most N rounds. A step can be read-only - it cannot change anything. Strategies are saved and reusable; each chat uses one or none. With one in use, the agent first proposes a plan that follows it, and Light Code counts each loop's rounds from the consultations that ran, asks the judging role for a verdict, and stops a loop at its maximum.
- **Each step can carry your instructions** (the ✎ on it), sent to that specialist whenever it is consulted under the strategy; a step without them is left to the main agent's plan. **The window shows what is running**: the step at work glows, the Now panel names it with each loop's round and verdict, and the Strategy button shows who is working.
- **Parallel boxes**: draw a box and drop steps into it; those specialists are consulted at the same time, each in its own process (`ask_agents`). **Contracts**: a connector can say what passes along it, and both specialists are told. **What passed between them**: every consultation under the strategy - what was asked, answered, the loop's round and verdict - is kept with the chat and shown in the window per step or connector; "Ask the agent why" has the main agent explain it from that record (`strategy_history`). Approvals from specialists working in parallel are shown one at a time.
- **Each specialist works in its own process with its own context**, in every mode: it remembers earlier questions in the chat, and near its context limit it writes its own key points and starts a fresh session with them. The main agent sees only its answers. Its tool calls run through your approvals, and the prompt names which specialist is asking.
- **The Auditor's and Anti Hallucinator's instructions can be edited** (Settings → Project), with Reset to default; the reply format they must follow is always added, so an edit cannot break them.

## 0.73.0

- **Team admins and owners' approval** (Settings → Project → Team admins, kept in the team's OpenSearch index): the first admin list saved for a project wins, and after that only an admin can change it - read-only for everyone else. Ids are Windows user ids, never names. Whoever creates a skill or tool owns it; a change by anybody else is not written but sent to the owner or an admin, and nobody - its author included - uses it until it is approved. **Settings → Team reviews** (admins, and owners with something to decide) lists what waits, for how long, with the diff, to approve and publish or reject.
- **Auditor** (Settings → Project, per project): records everything the agent does - your requests, its reasoning, every tool call, every approval with the literal action you were shown, every result, how each turn ended - to a journal on this machine with secrets removed, and to your own OpenSearch index (`light-code-audit-<you>`) when OpenSearch is connected. It tells you at once when the agent does something dangerous or not allowed (a command marked risky, a change outside the workspace, a refused path, a tool outside the mode) - a Windows notification. With a model chosen it also reviews each batch of steps and raises its own alerts.
- **Anti Hallucinator** (Settings → Project): watches the agent's reasoning and results, and when it states something the evidence does not support, contradicts a result, drifts from what you asked or loops, sends it a short note at its next step - shown in the chat as the reviewer's, never counted as your words, granting no permission.
- **Each runs as its own process with its own context and its own model** (Rust: `fire-fs watch`), using the chosen profile's auth and certificates exactly as the chat does. Every reply carries the observer's running notes, so near its context limit a fresh process starts from them - nothing has to be written when the context is full. A process that keeps failing is stopped and said so; recording never depends on it.
- **`read_audit_log`**: agents can read the audit record back for later analysis - a summary (counts by tool and day, alerts, sessions), then the records with filters; rows go straight into the dataframe tool.

## 0.72.0

- **A crashing Python tool no longer crashes the agent.** When `python.exe` crashed (Windows' "stopped working"), the next request written to the dead worker raised an error nothing listened for, and that ended the whole agent. Every program Light Code starts now has that error handled, and the agent logs a stray error and keeps running instead of stopping. The failed call says why the worker crashed - the Windows code in words and Python's last lines (`PYTHONFAULTHANDLER` is on for tools).
- **Nothing typed or done is lost to a crash.** The conversation is saved during a turn - after your message and after each tool result - not only when it ends, and the message you are typing is kept by the agent as well as the page, so a restart on a new port brings it back.
- **No "python.exe stopped working" box for programs Fire Code starts**: it kept a crashed worker alive until dismissed, and the agent waited out its timeout. The crash now ends the worker at once and is reported in the chat.
- **Tokens burned by each team member**, in Settings → Usage: input, output and cached tokens by person - with each person's share, a trend line and their models - and by model, against the previous period. The providers' own counts (estimated, and said to be, where a provider gives none). Recorded only into the team's usage store, like the rest of the dashboard: counts and the model, never the text. `usage_stats` can return them as rows.

## 0.71.0

- **The token bar shows the real count.** It read 175k of 262k while the gateway refused the request as too long: the bar was a 4-characters-per-token estimate, and code, JSON, paths and logs take more tokens than that. OpenAI-compatible gateways and vLLM are now asked for their count (Anthropic and Gemini already send it), the bar shows it after every reply, and it corrects the estimate for that model - so the bar, and the point where compaction starts, follow what the model really holds. A refusal that states the prompt's size corrects it too. A gateway that rejects the usage request is asked again without it.
- **AutoSys patterns use `=@`**: `JOB*UK` is sent as `filter=name=@JOB*UK`. It was sent as `name==JOB*UK`, an exact match, and found nothing. A single job name keeps `==`.
- **Export and import AutoSys on its own**: a new **AutoSys** section carries the site, addresses, gateway, test job and read-only setting - not your user name or any secret. Imported alone it replaces only the importer's AutoSys settings. DevOps now covers Confluence, Jira, Bitbucket, Jenkins and the team repository.

## 0.70.0

- **A grid made for filtering.** A funnel beside every column's name lists its values with their counts - search them, tick the ones to show. The filter box under each name takes text or a condition: `>50`, `10..50`, `<5, >=298` (either), `>10 & <50` (both), `!text`, `"exact"`, `=` for empty. **Columns** in the toolbar hides and shows columns, remembered per monitor. The row count says how many rows the filters leave, with Clear filters.
- **Fast with big grids.** Only the rows in view are in the page - the rest are spacers - at fixed column widths; each column's values are prepared once per check; typing in a filter waits for the pause. 100,000 rows filter and sort in well under a second.

## 0.69.0

- **"Updated by" comes from the file's history.** A monitor kept in the team repository takes who changed it, and when, from its commits in Bitbucket; one in a git checkout from `git log`. Otherwise from its labels - and a file saved before `updated_by` existed no longer shows its *author* as the last to change it. Changes lists the file's commits with their messages. The header and tooltip say "(Bitbucket)" or "(git)" when it came from a commit.
- **Never "Next 36 min ago".** A check that is due and not started says **Due since** the time it should have started, with the waiting reason when there is one; outside its active hours, Next is when they open.
- **The grid window's buttons are no longer cut off** in a window that is not maximized. The page's column grew to the table's width and the window clipped its right side; it is held to the window now, and the toolbar wraps.
- **Copy from the grid**: click a cell, Shift+click for a block, Ctrl+C; right-click for a cell, row, column or the whole grid; or the copy button for every row shown, with headers. Pastes into Excel as cells and into Word or Outlook as a table.
- **The scheduler starts with Fire Code**, even if it was stopped before closing.
- **Asked for a personal check, got a team one**: your own words decide now - personal, private or just for me makes it personal whatever the agent passes.
- **Refresh syncs the team's skills.** The host refused the sync request 0.68.0 sent, so Refresh only re-read the folders.

## 0.68.0

- **Checks start on time, and say why when they do not.** A tile says **waiting…** with the reason on hover (checking it can run here, its turn behind 4 running checks, a colleague's window, the executor starting) or **due N min ago**; the grid window says the same. The monitoring executor starts as soon as a monitor uses a tool, not when a check falls due, and a tool's timeout counts from when the executor is up. A share path is checked in the background, so an unreachable share no longer holds the window up. A check marked running with nothing in flight is let go rather than never running again.
- **A window whose winner never reports is taken over** - once, by one other member, three minutes past the check's timeout - so a colleague's Fire Code closing mid-check no longer leaves it unchecked.
- **Is the scheduler working?** A line at the top of the dashboard: running and when it last looked, with **Stop**; stopped, with **Start**; not responding, with **Start again**, which lets go of anything stuck and restarts its timer. Stopped stays stopped after a restart; Run now still works.
- **Refresh** on the dashboard syncs the team's bucket folders and repository now, reads the folders again, and says which monitors are new and which are gone.
- **Who wrote it, who changed it, and when**: in the tile's tooltip and the grid window's header, and **Changes** lists every version - when, by whom, what changed, and the monitor as it was. Team monitors' changes are shared in the team index, so everyone sees the same list. Editing the schedule on the dashboard labels the skill like any other save.
- **The grid window's buttons are icons with tooltips**, wrapping in a narrow window instead of being cut off.
- **Underscores in replies are kept.** `job_status_flag`, `PAY_*_USD`, `__init__` and other names with underscores lost them in a formatted reply, read as italics or bold. An underscore inside a word, or around a single dunder name, is now text; `_this_` and `__these words__` still emphasise.
- **Skills and Python tools record who saved them last** (`updated_by:` / `__updated_by__`), beside the author, version and time they already carried. The author stays whoever wrote it.

## 0.67.0

(0.66.0 is skipped.)

- **Delete history older than N days**: right-click a tile → Delete its history… offers everything, or checks older than 7, 30, 90 or any number of days; **Clean up…** in Monitoring settings takes the same choice for every monitor. Both remove checks here (with their grids) and your own records in the team index; colleagues’ stay theirs.

## 0.65.0

- **Every member sees every row of a team check.** The computer that runs it shares its whole grid in the team index, once per distinct grid and day, and the others fetch it: the newest check and past ones in History, whoever ran them. (Before, others saw only the alerted rows.) A grid over 5,000 rows or about 2 MB stays alerted-rows-only.
- **Big grids are drawn as you scroll**: 200 rows at once, more as you near the bottom; filters, search and sorting still cover every row. Before, the grid stopped drawing at 3,000 rows.
- **Clicking a check in History shows its whole grid straight away**, under the bars - every row, coloured as it was - with **Open in grid view** for filters and sorting. No button to press first. A check without a whole grid says why in one line: recorded before 0.64.0, or run on a colleague’s computer.

## 0.64.0

- **Show the grid as it was**: a check chosen in History opens its whole grid - every row, coloured as it was - read-only, with Back to now. Kept on the computer that ran it, once per distinct grid, for as long as its history.
- **Delete this check**: one check out of the history, here and your own record of it in the team index.
- **Monitors can use Fire Code’s Rust tools directly** (`records: true`): a feed file late, ERROR lines across logs, a table filtered - no Python in between.

## 0.63.0

- **History on a chosen day**: a date box beside 24 h / 7 d / 14 d / 30 d / 90 d.
- **A check chosen in History shows its details where you clicked**: under the bars, with the time, result, who ran it, rows read, how long it took and its alerts; a clear check says why it has no rows. It used to appear below the alert patterns, out of sight.
- **The card’s Run history button** no longer has a cut-off label; the tooltip says what it does.
- **Interval checks run on the clock**: every 10 minutes is once in each 10-minute window (10:00, 10:10 …), not 10 minutes after each machine’s own last run. Team members who started at different times now always claim the same window, so a check can no longer run twice around a window’s edge.
- **Only a computer that can run a team check claims it**: the source's path is reachable, or its tool exists, is approved here and is allowed - checked without running it. One that cannot shows **Runs elsewhere** (reason on hover) and leaves it to colleagues. After a check fails here, colleagues get the next windows for a while, unless nobody else is running it.
- **Team checks keep running offline**: without the team history, the check still runs here (tile: **Offline · N not shared**); once it is reachable, each offline check is written only if no colleague already checked that window.
- **Team checks are collected once**: Run now on a team check claims a two-minute slot, so several people pressing it together make one check and see it, instead of one each. Each computer keeps only the newest 200 checks of a team monitor; the full history is stored once, in the team index.

## 0.62.0

- **Context menus close on a click outside them** again, even after a click inside (a disabled item, a separator). Before, that first click used up the listener and only Esc closed the menu.
- **Team monitors can be edited and deleted**: a monitor that is a copy from the team’s bucket or team repository was greyed out in the menu and its Save did nothing. A schedule change is now uploaded to the bucket or committed to the repository; Delete removes it there and here, for everyone. The window says where it is saving and waits for the answer.
- **Check for new team tools** (Settings → Python): a colleague’s new tool is offered for approval at once.
- **The Python tab opens straight away** with the tools already approved, while Python starts.
- **Review all…**: monitors waiting for your review are listed together, each definition shown, and the ticked ones approved.
- **Snooze until…** a date and time, on a tile and in its window; and **snooze one row** of the grid (right-click it, or Snooze row in its details).
- **Run history button**: the bars across the bottom of a tile are one wide button that opens the monitor’s History (earlier days too); a bar opens that check.
- Monitoring tools are told to use Polars when it is installed, and the tool template’s call to another tool works (it passed a dict).

## 0.61.0

- **Edit a check’s schedule**: **Schedule** in its window, or right-click a tile → Edit schedule… - every N minutes or hours, only between two times, at set times of day, on chosen days. Only those fields of the skill file change, and an approved monitor stays approved.
- **Delete a monitor for good**: right-click a tile → Delete this monitor… (or ⋯ → Delete in its window), after a confirmation naming what goes: its skill file, results and history here, and your own checks in the team history. A copy synced from the team’s bucket or repository says why it cannot be changed here.
- **Personal checks need nothing set up**: an agent asked for a check makes a personal one when team history is not configured.
- **Monitoring tools that call other tools** work in the background check when they call another Python tool more than once.
- **Closing a chat shows the tab beside it** (to its right, else its left) instead of the codebase’s first chat.

## 0.60.0

- **Team monitors keep their history in the team’s OpenSearch index** (Settings → Monitoring → Team history) and need it. Every member may run a team monitor, but each check slot is claimed first, so it runs once across the team; everyone sees the newest check and who ran it. Writes never overwrite and cleanup removes only your own.
- **When checks run**: every N minutes within a run window (or from/until a time), at exact times of day ("07:30", or several), on chosen days.
- **History**: the grid’s History view - a bar per check, each alert’s pattern (new, ongoing, recurring at a time, comes and goes), and any past check’s rows. Kept 90 days by default; Clean up now; Delete its history per monitor.
- **Alerts explained**: double-click a coloured row for the author’s advice and the agent’s explanation; **Start a chat** opens a chat named after the alert in the codebase you pick, with what is known already typed in.
- Snoozed or paused monitors no longer colour the Monitoring button. Less memory: only summaries are kept, rows are read when a grid opens.
- Python tools may call the tools they declare (`__tool_calls__`): MCP tools, other Python tools and Fire Code’s reading tools - in a monitor’s check without a prompt.
- Test connection Details now lead with the likely cause; AutoSys says when its server pages an answer (a pattern finding only some jobs).

## 0.59.0

- **Monitoring.** A full-window dashboard of glowing tiles, one per monitor, under Team alerts and Personal, with search and filters by colour: red (failure), amber (warning), purple (no fresh data), blue (information), green (all clear), grey (paused, or waiting for your review). Hover a tile for what it watches; click it for its grid in a window of its own - cells and rows coloured by its alert rules, filters on every column, double-click a row for its breakdown, acknowledge an alert until it gets worse.
- **Run by Fire Code itself (Rust).** Monitors are skills holding a `monitor` block: what to read, how often, the columns and the alert rules. Fire Code finds them (personal, codebases, buckets, team repository), checks them on schedule with no model call, keeps their history and sends Windows notifications. SQLite and CSV/Excel sources are read by the Rust helper; a Python or MCP tool runs in a background agent with no window.
- **Notifications at your level**, per colour: off, counted on the dashboard, silent, with sound, staying on screen, or a looping alarm - with reminders, quiet hours and a per-monitor override. A team monitor runs only after you approve it on this computer.
- **Agents create and control monitors**: they reuse or write the tool, create the monitor (you approve the file), read its alerts and rows, run it, open it, and - with your approval - pause, snooze or acknowledge. Settings → Monitoring switches it on.

## 0.58.0

- **AutoSys on a server with its own addresses.** A pattern such as `JOB*UK` now works where the server has no pattern status address: the matching jobs are listed and each one's status read in turn (one job falls back to a definition carrying its status). Test connection passes on the job list too, and a 404 says what to do next.
- **The assistant finds and keeps the addresses.** `autosys_check_addresses` tries the saved addresses, the usual layouts (`/v1`, `/AEWS`, `/AEWS/v1`, `/api/v1`) and anything read on the office wiki, with a job you name, and shows what each answered. `autosys_set_addresses` saves the working ones after you approve - always asked, each changed address tried live in the prompt, paths on your own site only, never in a schedule or with read-only access.
- **Share them with the team**: Settings → Export → **AutoSys addresses** carries only `autosys.paths`; importing it changes nothing else of the importer's.

## 0.57.0

- **Open a branch chat's folder in VS Code to run and debug it.** Right-click a chat tab → **Open this branch in VS Code** (or **Open in File Explorer**) opens that chat's own folder - for a branch chat, its branch folder - where VS Code runs and debugs that branch. The agent in Fire Code can read the paused debug session from there. The sidebar's Open in VS Code still opens the codebase's own folder.
- **Copying a folder into a new branch folder.** `branches.copyFiles` now takes folders as well as files - for example an uncommitted `.vscode` - copying only what the branch does not already have. Help explains .vscode and virtualenvs in branch folders (a venv is never copied: it records absolute paths).

## 0.56.0

- **A repository with no commits yet now says so** when you open a branch, instead of showing an empty list and an empty "starting from" box. Git makes a branch with the first commit, so make one (Commit and push, or ask the agent) and the branches appear. Make branch is also disabled, with the reason on hover, whenever there is nothing to start from.

## 0.55.0

- **A new branch starts from the main branch by default.** In VS Code's New branch… and Fire Code's New chat on a branch, the "starting from" choice now defaults to the repository's main branch - the one the remote marks as default, else main, else master - instead of whatever branch is checked out. Any other branch can still be picked; the list marks the main branch and the one the codebase is on.

## 0.54.0

- **Every chat tab shows its branch.** Chats working in the codebase's own folder show the codebase's branch under their name, as the first chat does; a branch chat shows its own.
- **The + button offers New chat on a branch.** It always opens a small menu - New blank chat, New chat on a branch…, and any archived chats - instead of making a blank chat straight away when nothing was archived. Ctrl+T is still a quick blank chat. The codebase's right-click menu in the sidebar has New chat on a branch too.

## 0.53.0

- **Several branches of one repository at once.** VS Code: **Light Code: Open Branch in New Window** (also a branch button in Source Control) opens a branch - existing, fetched from the remote, or new - in its own folder beside the repository and its own VS Code window, where running, debugging, terminals and Light Code all use that branch. **Light Code: Branches** lists the branch folders with their state and closes one safely. Fire Code: **New chat on a branch…** opens a branch as a chat tab working in its own folder; each tab shows its chat name with the branch underneath (trimmed when long, keeping a Jira key whole, full name on hover) and renaming a chat never changes its branch; **Close branch…** removes the folder. Git keeps it safe: one branch in one folder at a time, a close checks for uncommitted and unpushed work first, and the branch itself is never deleted. Optional per project: files to copy into a new branch folder (such as .env) and a setup command (such as pnpm install), run once. Commands and debug sessions get LIGHT_CODE_BRANCH and LIGHT_CODE_PORT_OFFSET so two branches can run at once. Codebase instructions, settings and approvals are shared by a repository's branches.

## 0.52.0

- **Create, copy and change Jenkins jobs.** `jenkins_write_job` creates a job, copies an existing job into a new one, or changes a job - most often its parameters: add one, change a default, its choices or its description, or remove one (string, text, boolean and choice parameters). Anything else - script path, branch, schedule, agent label - is an exact edit of the job's configuration. "A job like platform/api but with a hotfix branch parameter" is one copy with new parameters. It always asks first, showing the diff of the configuration Jenkins will be sent, and cannot be set to always allow. It never deletes a job, never creates or copies over an existing one, refuses to save if the job was edited on Jenkins after you were shown the change, and is removed by "My access is read-only".

## 0.51.0

- **New skills and tools are for the team by default.** The assistant no longer asks; a skill or tool becomes personal only when you say so ("just for me", "keep it private").
- **Delete everywhere.** Each skill (Settings → Skills) and tool (Settings → Python) has **Delete everywhere**: the first press lists exactly what will go - every copy on this computer, the objects in each S3 bucket folder and its files in the team repository - and the second removes them. Bitbucket cannot delete a file through its REST API, so each repository file is replaced by a one-line "deleted by you on <date>" marker; history keeps the old version, and every Light Code treats it as gone - colleagues' unchanged copies in folders Light Code syncs are removed at their next sync, while a copy someone changed or keeps in their own project folder is reported in red rather than removed. The repository goes first, and if it refuses (someone changed the file meanwhile) nothing else is removed. Writing a new one of the same name brings it back. A button only - the assistant cannot delete for the team; on a shared server only an admin can.

## 0.50.0

- **Choose "Only me" or "The team" when a skill or Python tool is created.** The assistant asks who it is for (unless you said). **Only me** keeps it in your personal folder on this computer (%LOCALAPPDATA%\light-code\personal), used in every project in VS Code, Fire Code and the Node host, and never uploaded to a bucket, committed to the team repository or sent to the team skills pool. **The team** saves it where your team shares - the team repository and/or the bucket folder marked "Publish". The approval prompt says which before anything is written, and updating one keeps it where it is. Personal skills are marked **only you** in Settings → Skills and can be removed there. Not offered on a shared Node server.

## 0.49.0

- **New skills and Python tools are saved outside the project while the team repository is on**, in a folder of the repository's own (the panel shows the path), so they never land in the project's git. A folder you chose in Settings → Skills or Settings → Python, or an S3 bucket folder marked "Publish", still takes precedence. Skills and tools already in the project's .lightcode folders keep loading and are still committed.
- **Fixed: the agent could not read skills kept outside the project.** Skills in S3 bucket folders or the team repository's copy were outside every folder the agent may read: VS Code asked permission for each one, and Fire Code refused them. Every skill and tool folder is now readable without asking.
- **Fixed: after switching the S3 bucket folders off, editing a skill that came from the bucket showed as a conflict.** It is now committed as an ordinary update.
- The team repository needs no S3 bucket: a new user can set up Bitbucket, fill in the panel and press Sync now.
- **Hitting the model's context limit now suggests a new chat with a handoff.** The error offers **New chat with a handoff** (beside + at the top) alongside Compact now: the assistant writes up the chat - goal, decisions, what is done, next steps - and a new chat starts from it, so the work carries on.

## 0.48.0

- **Switch the S3 bucket folders off safely once the team repository has everything.** Settings → DevOps → Team repository → *Use the repository instead of the S3 bucket*. **Check** syncs the bucket and the repository, then confirms every skill and tool in the bucket folders is in the repository with the same content, and lists anything that is not (not committed yet, or different). **Switch bucket folders off** is offered only after a clean check, and checks once more before acting. It switches the skills and tools bucket folders off together, and only unticks them: nothing is deleted in the bucket or on disk, and ticking them again in Settings → S3 undoes it. Afterwards new skills and tools are saved in the project's folders and committed to the repository, and what came from the bucket keeps loading from the repository's copy. Both buttons are disabled, with the reason, when no bucket folder is syncing skills or tools.

## 0.47.0

- **Fixed: the team repository panel showed false "Not synced - changed both here and in the repository" warnings.** When a colleague's edit reached the repository before your S3 bucket sync brought it to your machine, your unchanged copy was reported as a clash. Now only a file changed on both sides is red. A file that is newer in the repository while yours is unchanged is listed in grey as "Newer in the repository" and clears once the bucket catches up. Line-ending differences (Windows CRLF against LF) and a leading byte-order mark no longer count as changes. Existing sync records carry over; the next sync clears the false warnings.

## 0.46.0

- **Fixed: the team repository committed almost nothing when skills and tools live in an S3 bucket.** It committed only the folder new skills are saved in and skipped every file a bucket sync had brought down, so a team keeping its skills and tools in a bucket saw one skill and no tools reach the repository. It now commits everything skills and tools load from - the save folder, the project's `.lightcode` folders and every S3 bucket folder (never the repository's own copy). Two people committing the same bucket file agree rather than conflict, and an edit made in the bucket is committed by the next sync. The same name in two folders on one machine: identical is one file; if they differ, the one Light Code uses is committed and the other is listed under Needs attention. Press **Sync now** once after updating.

## 0.45.0

- **AutoSys: runs today or in the last N hours, and who started them.** `autosys_runs` takes a list of jobs and reports each run's start, end, status and exit code, and whether it ran on its schedule, was started **by hand** (with who sent the start and when) or was an automatic retry. It reads the server's run history and event history; where your server keeps those elsewhere, set `autosys.paths.runHistory` / `eventHistory` - the tool says which is missing. A run with no event record is reported as "not known", never guessed.
- **AutoSys Test connection can check a named job.** Fill in *Job to check in Test connection* and the test reads that job's definition - the same request as `<site>/job/<name>` in Postman.
- **Python tools that always ask.** A tool with `__always_ask__ = True` at module level asks before every run for everyone who has it: no "Always allow", and no auto-approve covers it. Ask the assistant to add it when it creates the tool.
- **Banned calls for Python tools.** Settings → Python → *Banned calls*: functions or modules no tool may use (`os.system`, `subprocess`, `someLib.someFunction`). Every tool is checked when it loads and before each call, through import aliases, and refused with the line named.
- **A team repository for skills and tools.** Settings → DevOps → *Team repository for skills and tools*, offered once Bitbucket is set up and using its token: a project, repository, branch (created from the default branch if main is protected) and folder. Existing skills and tools are committed on the first sync, changes are committed as you make them, and colleagues' are brought back every few minutes. Nothing is overwritten - a file changed on both sides is listed, not replaced; a deleted skill or tool stays in the repository. Only your own files are committed, never copies synced from an S3 bucket, so the two syncs cannot bounce files. Included in export/import under DevOps.
- **"Needs attention" shows background failures**: a team repository or bucket sync that failed or skipped a file, and Python tools that did not load, first in Settings → Usage.
- **Fixed: a tool approved in VS Code had to be approved again in Fire Code.** Approved tool code is now one list per Windows user (`%LOCALAPPDATA%light-codeapprovals`), shared by the extension, the Node host and Fire Code; Fire Code's earlier approvals are carried over.
- A skill identical in two folders (yours and a synced copy) is no longer reported as shadowed.

## 0.44.0

- **Fixed: AutoSys requests went to the wrong address (HTTP 404).** Every request added /AEWS to the site address, so an address that already ended in /AEWS asked for /AEWS/AEWS/... . The site address is now used exactly as you type it - include the web services prefix, e.g. https://autosys.example.com:9443/AEWS - and only the resource and its query are added (/job-run-info?filter=...). Test connection's Details show the exact address used. If you set request paths by hand in config (autosys.paths), they are unchanged.

## 0.43.0

- **"My access is read-only" on every DevOps connection** (AutoSys, Jira, Confluence, Bitbucket, Jenkins). Ticked, the tools that would change something there are left out entirely and the reading tools tell the assistant the access is read-only - so it explains what someone with access would need to do instead of trying, and you are never asked to approve a change the server would refuse.
- **More ways to read AutoSys.** Status can be narrowed by machine ("what is running on host X"), by time ("what failed in the last 6 hours") and to long runners ("running longer than 2 hours", with how long). Finding jobs can be narrowed by machine, owner, box, type, calendar or text in the command ("which jobs call load_gl.sh"). New: `autosys_machines` (machines like autorep -M, with the jobs running on and defined on one), `autosys_schedule` (what starts in a time window or on a day, from start times, days and run calendars), `autosys_calendar` (a calendar's dates, or whether a day is in it) and `autosys_global_variables` (like autorep -G). A server that answers one of these somewhere else is told which address setting to change.
- **Test connection shows its details.** Under the result, **Details** lists every request it made - the gateway's token request first - with the address, HTTP status, response headers and the start of the body; passwords, tokens and secrets are masked, and **Copy details** puts it on the clipboard for whoever runs the service. It opens by itself when the test fails.
- **Clearer sign-in errors from DevOps sites**: messages now name the HTTP status (401 not signed in, 403 forbidden) so they can be compared with Postman, and AutoSys and Jenkins are no longer told about a "personal access token" they do not use.

## 0.42.0

- **Fixed: Save SVG and Save PNG on a diagram did nothing** in VS Code and Fire Code. They used a browser download link, which neither window acts on. They now open a Save dialog (VS Code's own; a Windows one in Fire Code, starting in Downloads), show "Saving…" while it works, then say where the file went - or why it could not be saved. In a plain browser they still download.
- **Buttons show they are working.** A button that sends something to Light Code (Save, Test connection, Sync, Send…) now shows a small spinner and a busy cursor until the answer comes back, instead of looking like nothing happened for a few seconds.
- **Fire Code's own buttons press visibly**: dialog buttons sink and darken when clicked (the secondary ones did not react at all).

## 0.41.0

- **Close or archive a chat, and new chats start blank.** Fixed: a new chat could open showing an earlier chat's conversation - it was given the number of a closed chat and so opened that chat's folder. Numbers are never reused now. Closing a tab (×, middle-click, Ctrl+W, right-click) asks **Archive** (keeps the conversation and takes the tab away) or **Close and delete** (removes its conversations, reports and log). With chats archived, + offers *New blank chat* or any archived chat, which opens where it was left; archived chats can also be deleted from there. Ctrl+T is always blank.
- **Choose which skills go to the team.** Settings → Project → Team skills → *Choose which skills to send*: untick a skill to keep it to yourself. The choice is remembered, the Send button counts what goes, and a skill you untick after sending it is taken back from the pool on the next Send (only your own copy). Check status shows it as "kept to yourself".
- **Defaults for a skill's inputs.** Settings → Skills → a skill → *Defaults for its inputs*: placeholders written `{{name}}` or `<NAME>` are offered as boxes, and any other input can be added by name. The assistant uses them instead of stopping to ask, says which it used, and still asks for anything without a default; a value you give in the chat wins. Kept in your own settings, never in the skill.
- **Fixed: codebase instructions were easy for the model to ignore.** They sat in the middle of a long prompt, followed by thousands of words of tool and mode guidance. They now come last (before only a chat's plan) and are named at the very start, with plainer wording that they apply to every reply.
- **AutoSys through a gateway: paste the sign-in header value yourself.** With *Also send an AutoSys sign-in header* ticked, a new *Header value* field takes the whole value (for example `Basic ` + base64 of username:password). It is sent exactly as stored on every AutoSys call, beside the gateway's Bearer token, in the header you name (for example `x-api-authorization-header-for-service-provider`), and kept in secure storage - the username and password are then not needed.

## 0.40.0

- **Fixed: enabling an add-on could fail out of sight and leave no tab.** If starting it threw, the add-on list never came back to Settings, so no Linux tab appeared, and the reason went to the chat behind the Settings page (Fire Code showed nothing at all). Now the add-on stays enabled and its tab appears whatever happens; the reason is shown on the Add-ons tab, with the add-on's log and a **Start again** button; a failure preparing one add-on no longer stops the other MCP servers starting; and a start-up failure when Light Code opens is shown on the Add-ons tab too, with the full error in the log.

## 0.39.0

- **Set up SSH key**, one press on a Linux machine that signs in with a password: makes one key for this PC (`.ssh\light-code_ed25519`, reused for every machine), adds its public half to the machine's `authorized_keys` using the stored password, proves the key works, then switches the machine to it. A button only - the assistant cannot call it.
- **An add-on's tab lists the tools it gives the assistant**, with whether each asks first.
- **Add-ons installed globally are found with nothing to set**, also where `npm config set prefix` moved npm's folder, and beside node.exe (nvm-windows).
- **Fixed: "New chat with a handoff" refused straight after a reply** with "A reply is still running": the reply had said it was done but was still saving the chat. The button now waits for that instead of refusing.
- **Settings → Add-ons** (puzzle piece): installed add-ons, Enable, and the folders to look in - now with **Browse…**. The MCP tab lists only the servers you configured yourself. An add-on's own tab (Linux) shows only while it is enabled - disable it and the tab goes, keeping what you entered - and lists its tools with Ask first / Always allow / Never, changed right there.
- **Browse buttons work in Fire Code**: they open a Windows file or folder dialog. Before, every Browse button in a chat's settings did nothing there.

## 0.38.0

- **Add-ons can bring their own settings tab.** An add-on declares its fields in `package.json` and Light Code draws the tab, with the add-on's own icon; it appears only while the add-on is installed. What you enter is kept in your settings, passwords in secret storage, and the add-on receives them when it starts.
- **New: the Linux add-on** (`npm i -g @chosengeneration/light-code-addon-linux`). Add your Linux machines with short labels on its Linux tab; the assistant can then run read-only commands there (disk, processes, logs, services, containers) and download files to investigate. SSH runs inside Node - no plink, no ssh.exe, no new program - with one sign-in per machine reused and a refused sign-in never retried. Commands that could change a machine are refused before they are sent, and every command is approved like any other tool.

## 0.37.0

- **Fixed: chat tabs stuck on "That link has already been used".** A chat page loaded a second time with its first, single-use link was refused - after a restart, or when a page unloaded while hidden came back. The fresh link that followed never reloaded it, because it differs only after the `#`, and changing only that part of an address does not reload a page. Now a page that already holds its session in that window carries on with it; Fire Code gives a fresh link a new frame, which always loads, unless the page is already connected; and the page reloads itself if a fresh link arrives anyway.

## 0.36.0

- **`.hubignore` for JupyterHub codebases.** Files and folders it lists are never synced, in either direction: `.gitignore` syntax (`dist/`, `*.log`, `/build/`, `!keep.me`), in any synced folder, applying beneath it. Dot-files, `node_modules`, `.git`, virtualenvs and Python caches were skipped already and still are; a `!` line brings one back (`!.editorconfig`). The `.hubignore` itself is synced, so the hub and other machines follow it. A file synced before a rule listed it simply stops being synced; nothing is deleted on either side. The agent writes one when it sets up a Node, Angular or other build project in a hub folder, before installing or building.

## 0.35.0

- **Codebase instructions, edited in Fire Code.** Right-click a codebase → *Codebase instructions…*: what every chat on that codebase is told with every message, ahead of the standing instructions (where they disagree these win; what you say in a chat wins over both). A save reaches every chat from its next message - nothing restarts. *Edit standing instructions* in the same dialog opens those too.
- **Much less memory.** Each chat's agent process is about 130 MB smaller (237 MB → 103 MB idle): its bundle had been carrying old exported copies of itself. Chat pages you are not looking at are unloaded after 5 idle minutes while their agents keep running (Settings → *Unload hidden chat pages after*; never while working or waiting for you) and reload when opened. WebView2's disk cache is capped at 32 MB.
- **Less disk per chat.** A codebase's chats share one checkpoint store, one Python venv and one set of index bookkeeping, so a new chat no longer adds another copy of the codebase's snapshots or another venv.
- **Add-ons: more tools from Node packages you install.** An add-on is an npm package whose `package.json` carries `"lightCode": { "addon": { "main": "server.js" } }`, where `server.js` is an MCP server. Install it with `npm i -g`, then Settings → MCP → Add-ons lists it; press Enable, read the program it will run, and confirm. Its tools appear as `addon-<name>__<tool>` and are approved like any other tool. Installed is not enabled, an update stays off until you enable the new version, and a repository's own settings can never switch one on. `examples/light-code-addon-hello` in the source is a complete one to copy.

## 0.34.0

- **New chat with a handoff.** A button beside + starts a new chat from a handoff of this one, instead of compacting: the assistant writes up the goal, what is done and decided, the current state, open questions and next steps, and the new chat opens with it as its first message. Your own messages are quoted word for word, and the files read and changed and the commands run are listed from the actual tool calls, so nothing important rests on the summary alone. A progress panel shows each step and how much has been written, with Cancel; a failure leaves the chat as it was. The old chat stays in History.
- **Read a program paused in VS Code's debugger.** With a VS Code window open (Light Code 0.166.0 or later there), `read_debug_session` reads its call stack, variables and recent output - every open window is asked, and the one stopped at a breakpoint wins. Read-only. IntelliJ and PyCharm are not supported yet.

## 0.33.0

- **Edit skills, tools and the standing instructions without leaving the app.** Where there is no code editor - Fire Code, the browser host, JetBrains - *Open* (and the standing-instructions button) now opens Light Code's own editor: a full-panel text box with Save (Ctrl+S), Close (Esc) and a Markdown preview. Before, it only pasted the file's text into the chat. A save is refused if the file changed on disk after you opened it, rather than overwriting that change; line endings are kept as the file had them. Editing a Python tool sends it back for approval, as any change to its code does. On a shared server only an admin can save.

## 0.32.0

- **Copying a reply keeps its formatting.** Select part of a reply and press Ctrl+C, or use the new **Copy** button on a reply: tables (with borders and a header row), headings, lists, quotes and code paste into Word, OneNote, a wiki or an email as they look in the chat, in dark text on white whatever the editor's theme. Before, a copy carried the theme's colours (white text that vanished in Word) and lost table borders.
- **Confluence pages look like the chat.** The assistant can now write a page as the same Markdown it uses in replies, converted to Confluence's own format: real headings, tables with a header row, code in Confluence's code macro, quotes, lists and links. Before, it had to hand-write Confluence's XHTML, which came out plain. The approval shows the converted page.
- **Links in a reply open in your default browser.** In Fire Code a click opened the site inside the chat, where most sites refuse to appear ("content is blocked"); in the browser-based host it replaced the chat page. Links now always open in a new window, which VS Code and Fire Code send to the default browser (mail links to the mail app).
- **AutoSys behind Apigee says what goes where.** The token is fetched with the consumer key and secret alone; your AutoSys username and password go only with job calls, never to the token URL. The panel used to read as if the gateway replaced the username and password, and called the key and secret "client id" and "client secret". It now uses Apigee's names and says so; a test pins that the token request carries no AutoSys sign-in.

## 0.31.0

- **A renamed first chat keeps its name.** The name was saved, but the list of codebases sent to the window left that one field out, so the tab still said "Chat 1". Names given to any chat now show at once and come back after a restart. A test now fails if a saved codebase field is not sent to the window.

## 0.30.0

- **Fire Code: double-click rename works**, for every chat including the first. Selecting a tab moved focus into the chat a moment later, which closed the rename box before anything was typed. Right-click a tab for Rename chat, New chat, View agent log and Close chat.
- Every greyed-out button in Fire Code's window, and in its chats, says why when hovered.
- **DevOps → AutoSys reads as username and password.** The username box now comes before the password and is no longer marked optional; the password field, its placeholder, the panel summary and the Remove button all say "password" instead of "token".

## 0.29.0

- **Rename any chat, the first one included.** Double-click a chat tab, or right-click it → **Rename chat**. "Chat 1" could not be renamed before, and renaming the others was only by a double-click nothing on screen mentioned. The name shows on the tab, in the window's title and in notifications. Right-clicking a tab also offers New chat, View agent log and Close chat.

## 0.28.0

- **GitHub Copilot as a provider.** If Copilot is signed in to in VS Code, choose the **GitHub Copilot (from VS Code)** preset in Settings → Providers and pick one of the models your Copilot plan offers - no key, URL or certificate. It goes through VS Code's own Language Model API: VS Code makes each request with Copilot's sign-in, Light Code never sees a token, and the first request asks in VS Code whether Light Code may use Copilot. Requests count against your Copilot plan. Fire Code, the Light Code host and the JetBrains plugin on the same machine use it through an open VS Code window with the Light Code extension, over a local pipe only your Windows account can use.

## 0.27.0

- **A second chat no longer says the scheduler is stopped.** Only a codebase's first chat runs its schedules, so a job never runs twice; the others said "The scheduler is not running — nothing will fire" and offered a Restart that started a second timer. They now say the first chat runs them, and offer no Restart.
- **The company-directory lookup no longer uses PowerShell.** It ran `powershell -EncodedCommand` with an Active Directory search, which raised a security alert on a managed machine; machines doing the same lookup through the Rust helper raised none. It now goes only through the Rust helper (Windows' own LDAP client), and with no helper it is simply not used. In the background only you are looked up; authors and colleagues are looked up when the usage dashboard is opened.
- The helper's `dataframe` operation (Polars) is now a build feature, on in Fire Code; the VS Code extension carries the helper built without it.

## 0.26.0

- **Monthly roll-up of usage statistics.** Three days after a month ends, each machine merges its own day files for that month into one month file, reads it back to check every event is there, and only then deletes those day files - so a year is about a dozen files per person and machine instead of a few hundred, and dashboards over long ranges stay fast on S3 and vector stores. Only a machine's own files are touched; nothing is ever counted twice, even mid-way; a late day for a finished month still counts. Fire Code's helper reads month files and skips their leftover days the same way.

## 0.25.0

- **`usage_stats`: the usage data as a tool.** Ask the assistant for any metric the dashboard does not draw - it reads the same data (summary, every use as a row, installed skills and tools, who people are) and works it out with `dataframe`.
- **Usage collection is safe with several windows or chats open at once.** Each session now writes only its own queue files, a day is sent again whenever any of its files grew, and whoever sends a day checks afterwards that nothing changed meanwhile - so no event is lost, none is counted twice, and the one-time import of past chats cannot run twice. No locks, so nothing can be left stuck by a window that closed. The older queue file is moved over automatically.

## 0.24.0

- **People on the usage dashboard come from the company directory.** On a domain-joined Windows machine, display name, email, department (the team), title and office are read in the background for you, every author of a skill or tool, and every colleague in the numbers - by Fire Code's Rust helper when it is installed, otherwise a fixed PowerShell script; search only, as the signed-in user. Off a domain, a user-info tool or a skill describing the lookup is used instead.
- **Leaderboard.** Rank authors by most written, most impact (uses × people reached) or most active this period (skills and tools added or updated in the range), with a This period column.
- The helper gained a `directory` operation (wldap32, read only).

## 0.23.1

- **Help: user-info tools for the usage dashboard.** `light_code_help` now says which tool names are found automatically (the `py__` or MCP prefix does not matter - `py__whoami`, `py__get_user_info`, `py__employee_lookup` are; `py__getuserinfo` is not and has to be named in Settings → Usage), and how to have the assistant create a `whoami` tool: the six fields to return, credentials through `__credentials__`, and a skill to teach it the directory.

## 0.23.0

- **The usage dashboard collects by itself.** Wherever the team already shares a store - an OpenSearch connection first, then any other vector store, then a team S3 bucket - collection starts without being switched on (Settings → Usage can pick a shared folder instead, or stop it on one machine). The first time, conversations already saved on the machine are imported so the dashboard has history from day one - by Fire Code's Rust helper when it is installed. If a tool that looks users up is available (whoami, user_info, employee_lookup, ...), the assistant calls it once and records your name and team, so the dashboard shows people and a By-team table instead of login names. The helper gained a `usage` operation: shared-folder shards written atomically and read in parallel, and the import of saved conversations.

## 0.22.0

- **Usage dashboard (Settings → Usage).** Which skills and tools are used most, by whom, who writes them, and what has gone unused - for you or the whole team, over 24 hours to a year or any date range, each figure compared with the previous period. It lists problems (the same name with different content, identical skills under two names, near-identical names, failing tools, tools not loaded, skills colleagues use that are missing here) and lets you open or delete unused skills and tools from this project's folder. Collection is off until you choose a shared folder, S3 bucket or vector store the team can reach; only names and times are recorded, never arguments or files.

## 0.21.0

- **Large tool results become tables, and joins can be built in steps.** When a tool returns more JSON records than fit in the reply, `dataframe` reads them by the handle in the truncation note - nothing is retyped. `steps` names intermediate results (totals per owner, then join the owners' teams) that later queries can join and alias like any source.

## 0.20.0

- **Join data from anywhere with `dataframe`.** A source can now be a SQLite table or read-only query, a JSON file of records, or records the assistant already has (results from Jira, an API call, a mail search) passed straight in - and joined in one SQL query with CSV, Excel and clipboard data.

## 0.19.0

- **Search file contents across folders and shares** (`grep_files`, Fire Code's Rust helper): text or a regular expression with context lines, several folders, drives or shares in one search, filtered by file name, extension and date; reads UTF-16 files, and lists every file or folder it could not read with Windows' reason.
- **DFS shares work.** A DFS path was followed to the server behind it and opened there, which can be refused even when the DFS path works for you (a NAS share was never affected). DFS paths, and drive letters mapped onto DFS, are now used exactly as written.

## 0.18.1

- **Switching to the lighter prompt is fully automatic.** Adding a search index, or switching on another integration later, now indexes the tool documentation in the background within seconds; before, it waited for an unrelated change, and the hidden tools were found only by name meanwhile.

## 0.18.0

- - **Much less context used by tool descriptions when a search index is configured.** The Excel, Outlook, Confluence, Jira, Bitbucket, Jenkins, AutoSys, JupyterHub, S3, API, data and Python tools now keep their full instructions in the documentation index instead of every request: the prompt lists them by name and tells the assistant to look them up with `search_docs` before using them or planning a job. With everything switched on that is about 38,000 tokens of tool definitions down to about 11,000 per request. Without a search index nothing changes.

## 0.17.0

- **Proxy for API calls** (Settings → Network): an HTTP and an HTTPS proxy for `http_request`, written with the login in the address (`http://user:password@proxy:8080`) - the password goes into secret storage, never into settings - plus hosts to reach directly. Works for ordinary and negotiate (Kerberos/NTLM) requests.
- Light Code's help now knows the fast Rust tools and where they are available (Fire Code, or VS Code with Fire Code installed), and lists the settings tabs as they are now.

## 0.16.0

- **Call REST APIs** (`http_request`): GET and POST with headers, to hosts you name in the chat - give it an API's documentation and it can try the API. Kerberos/NTLM negotiate as your Windows login, a provider profile's auth (an Apigee gateway token), CA and client certificates, and 202 Accepted polled until done. Credentials go in as `${secret:NAME}`, never pasted; every request asks first.
- **Use Python libraries in parallel** (`python_library`): list, describe and call the functions of a library kept in a folder with its DLLs (pricing libraries, say) - thousands of calls at once across worker processes, each with its own interpreter, so the GIL does not serialise them. Tell it the folder, or save it in Settings → Python → Library folders; without one it asks. Lists of lists come back as tables.
- **Data analysis** (`dataframe`): Polars SQL over CSV, Excel sheets and the clipboard - joins across files, grouping, window functions and pivot - with forgiving reading that never drops a value: a column becomes numbers or dates only when all of it converts, and the answer says which columns stayed text and why.
- **VS Code uses Fire Code's Rust tools when Fire Code is installed**: big files, tables, SQLite, dataframes and the Python library pool, with nothing extra in the extension.
- Fire Code now records where its Rust helper is, so Light Code in VS Code can use it.

## 0.15.0

- **Read SQLite databases fast, safely.** A new `query_sqlite` tool (Fire Code's Rust helper) shows a database's tables and row counts, runs read-only SQL, filters and groups big tables on every CPU core, and finds text anywhere in the database. It never creates a database - a wrong path is reported, not turned into an empty file - refuses writes, and never blocks the application that owns the database: classic databases are read without taking any lock (and checked for writes that landed mid-read), and WAL databases as a WAL reader, which never blocks a writer.

## 0.14.1

- **Asking it to message someone in Teams now sends the message.** "Message Ravi about the PR" opens the chat and presses Enter (after you approve, with the same safety checks); only asking for a draft leaves Send to you.

## 0.14.0

- **No Review or Variables tab on your own machine.** Both belong to a shared server (`--server`); a local run, which is every Fire Code chat, no longer shows them.
- **Teams can send, when you say so.** Ask for the message to be sent and `teams_open_chat` presses Enter in Teams for you - only once a Teams window has been in front and steady for a couple of seconds, and still is at that moment. Otherwise nothing is pressed and it tells you the message was not sent. The approval says plainly that it will send.

## 0.13.0

- **Merge an approved Bitbucket pull request, and tag it.** `bitbucket_merge_pull_request` merges a pull request once a reviewer has approved it - refused while nobody has, anyone marked it needs-work, it has conflicts or Bitbucket's merge checks say no - and can then create a tag on the merge (e.g. `v1.4.0` on master). Always asks first; never runs in a schedule. It still cannot approve or decline.
- **Tell a colleague in Teams.** `teams_open_chat` (Settings → Tools, off by default) opens a Teams chat with the people you name, the message already typed in - such as the new pull request's link. You press Send; it cannot send by itself. Uses the Teams app installed here and your own account, no Graph API.

## 0.12.1

- Light Code's help now describes VS Code's commit-message button by its own icon rather than as a sparkle.

## 0.12.0

- **Bitbucket files can be read behind single sign-on.** Reading a file sent the request to Bitbucket's web `/raw/` address, which a SAML site answers with its login page whatever the token, so pull requests could be listed and files could not. Files are now read through the REST API, like everything else. A login page where data was expected is now reported as single sign-on, naming what to check.

## 0.11.1

- **A formatted answer no longer collapses into a paragraph as the reply ends.** When the assistant wrote its answer and then finished with a short summary, the summary replaced the answer on screen. Both now show, the summary below; a summary that only repeats the answer is shown once.

## 0.11.0

- **Git for JupyterHub codebases.** The repository is on the hub, so the change counts, **Commit and push**, **Pull** and **Write with agent** now run git there, through the codebase's agent (while its chat is running). Commit saves your local edits to the hub first; pull is fast-forward only and copies the changes here afterwards. The agent can run any other git command with `hub_run`.
- **Browse a hub from any codebase.** `hub_browse` lists folders, finds files and reads them anywhere your hub user can see, read only - in the hub codebase beyond its added folders, and in every other codebase for each hub codebase, by its @name, without a second token.
- **`hub_run` works.** On the Node host the WebSocket a kernel needs was dropped on the way, so every hub run failed with "This host cannot open the WebSocket a kernel needs".
- **A chat woken from sleep opens at its newest message**, not its first.
- **Compaction follows the model actually deployed.** A self-hosted model's real window (vLLM's `max_model_len`, or the number in its "maximum context length" refusal) is learned and used; a window set on the profile still wins.
- **Long chats keep their context.** A model Light Code did not recognise (most gateway aliases, and newer families such as Claude 5, GPT-5, Gemini 3, DeepSeek V3) was treated as a 32k window, so history was summarised after a few steps and only the last dozen messages survived. History is now compacted **only when you say so** - **Compact now** under the token bar, or tick **Compact automatically** beside it - and then only against a window Light Code actually knows. Summaries keep about a third of the window verbatim, and **your own messages word for word**, every time.
- **A reply that hangs is retried.** A request that sends nothing at all for 5 minutes is stopped and sent again, instead of showing "thinking" for ever.
- **Connection problems are retried by themselves.** A dropped connection, a gateway error (5xx), rate limiting (429) or overload is retried up to 3 times, waiting a little longer each time, and the chat says "Retrying in Ns". A rejected key, bad request or certificate problem is never retried. Both numbers are in Settings → Approvals → "Unresponsive or failing model".
- Carries Light Code 0.118.0.

## 0.10.0

- **Commit and push, and pull, from a codebase's row** (hover it). The commit dialog lists what changed and has **Write with agent**: the codebase's model drafts a message from the diff, you edit it, and nothing is committed until you press the button. Pull is fast-forward only and says so when the branches have diverged.
- **Hover the git counts to see the changed file names.**
- **Code blocks in replies** have a tinted background, as in VS Code, instead of disappearing into the page.
- **Drop any file or Outlook email into the chat.** Big logs, PDF, Word, Excel and messages dragged out of Outlook (up to 20 MB) used to be refused with "too large - save it and tell me where"; they are now saved to a temporary folder and read, an email's own attachments included. A long one is cut with its path, and the assistant reads the rest without asking.
- **`outlook_read_email` reads the attachments** - PDF, Word, Excel, attached emails and text; pictures are shown to a model that can see.
- **What you type is kept** when you switch away (Settings, History) and come back, and when the page reloads.
- **Compaction when the token limit is reached.** If the model refuses the conversation as too long, older messages are summarised at once and the request is sent again; if it still cannot fit, the message says what to do. A **Compact now** button under the token bar does it on request.
- **Excel recalculation** (`excel_calculate`): a range, a sheet (Shift+F9), a workbook or everything open (F9, Ctrl+Alt+F9). Reports manual calculation mode and what the cells now show; can select the range.
- Carries Light Code 0.117.0.

## 0.9.1

- **The agent now uses the fast Rust file tools without being reminded.** They were always available, but nothing said when to prefer them, so the agent read big logs with read_file and listed folders with shell commands. The instructions now say which job each one is for (finding files, reading several at once, big logs, CSV/Excel, copy/move, zip), in Auto mode too.
- Carries Light Code 0.116.0.

## 0.9.0

- **Approve a Python tool once for every codebase.** Approving records the tool's exact code for this machine; every codebase holding the identical file approves it too, within seconds, with a note saying so - wherever the copies live. A changed byte still asks; a decline stays a decline.
- **Python tools can read saved credentials safely.** A tool declares what it needs, `__credentials__ = ["Corp LDAP"]`, and reads it with `light_code.credential("Corp LDAP")`. Only declared credentials are given, only to the approved tool, and any value handed out shows as [REDACTED] in what reaches the model. The approval card and diff say "Reads saved credentials: ..." (Fire Code; elsewhere use a secret variable).
- **Fix: JupyterHub copies moved out of Fire Code's protected data folder** (to `fire-code-hub` beside it). Inside it, the fast Rust search and file tools refused the codebase's own files. Copies made by 0.8.0 are moved on the next start.
- Carries Light Code 0.115.0.

## 0.8.0

- **JupyterHub folders as a codebase.** Add codebase → **On JupyterHub**: the hub address, your user name, the folders, and an API token (kept encrypted in Credentials, only ever sent to that hub). Fire Code keeps a copy here so reading and searching are fast; every edit the agent makes is saved back to the hub, and never over a change made there meanwhile - that edit is kept here and reported instead. Changes on the hub are fetched every few minutes.
- **Code runs on the hub**, where its libraries are: `hub_run` runs Python in a kernel kept for the session, a script from its own folder, or a shell command; `hub_inspect` looks up a library that exists only on the hub. Every run asks first and shows the code.
- Right-click a hub codebase → **JupyterHub settings…** to change the address, folders, kernel or token.
- Carries Light Code 0.114.0.

## 0.7.1

- **A codebase's own @ name works in its own chats** (`@tyj:src/main.rs` in tyj's chat). Before, only other codebases' names did, so the picker stayed empty.
- When @ finds no file or folder name matching what you typed, the picker says so instead of disappearing.
- Carries Light Code 0.113.0.

## 0.7.0

- **Python tools from a bucket are reviewed once, not once per codebase.** Every codebase and chat now uses one copy of each bucket folder, and the approval is kept with it; approve in one codebase and the others stop asking within a few seconds. They ask one more time after this update.
- **Right-click a codebase to see its @ name**, with a Copy button.
- **Credentials shared from VS Code**: a username and password for the same connection now arrive as one login (offered as "— username" and "— password"), replacing the two loose entries earlier versions made.
- `@payments-api` on its own attaches that codebase's top folder (it used to look for a file called payments-api).
- A search connection's Username can be a saved credential, like its Password.
- Hovering a dropdown, or any choice in it, shows the full text when it is cut short.
- Carries Light Code 0.112.0.

## 0.6.1

- **Sharing keys from VS Code no longer fails with EPERM.** Fire Code hung up before VS Code had read its answer, so a share that had worked was reported as failing; and between two callers there was a moment when Windows refused a connection outright (EPERM). It now waits for the answer to be read and always has the next connection open.
- Carries Light Code 0.111.0 (unchanged).

## 0.6.0

- **Renamed to Fire Code.** Install `@chosengeneration/fire-code` and run `fire-code`. Codebases, chats and credentials move across from Sun Code (or Sun Light Code) on first start; then `npm uninstall -g @chosengeneration/sun-code`.
- **See at a glance which codebase is waiting for you**: a "!" on top of its tile, an amber row saying what it needs (your approval, an answer to its question, a form), a marked chat tab, a "2 waiting" button that jumps to each in turn, the count in the title bar, and a flashing taskbar button when Fire Code is in the background.
- An agent that ends its turn by asking you a question now counts as waiting for you, not finished.
- Carries Light Code 0.111.0.

## 0.5.3
## 0.5.3

- **Refer to other codebases.** Type `@` and the other codebases are listed first; pick one (`payments-api:`) and the picker carries on inside it, or type `@payments-api:src/app.py`. Every agent also knows the other codebases by name and may read them; writing there asks every time.
- **`@` search runs on the Rust helper**: faster in big codebases, and files your .gitignore excludes stay out.
- **Parallel chats, safer**: a shell command naming a file another chat changed since this chat read it is refused until it reads the file again; Rollback asks before undoing changes another chat also made to the same file.
- Carries Light Code 0.110.0.

## 0.5.2

- **Git changes in the sidebar**: a codebase managed by git shows how many files are new, modified and deleted (+3 ~5 −1), with the branch on hover. Refreshed every 30 seconds, when you open the codebase, and when an agent finishes; it never takes git's lock.
- Carries Light Code 0.109.0.

## 0.5.1

- **Sun runs the schedule timetable.** A codebase no longer has to stay awake all day for its schedules: Sun wakes it a minute before a job is due — asleep, or never opened this session — and lets it sleep again a couple of minutes after.
- Fixed: earlier versions never noticed a codebase's schedules, so a sleeping codebase's jobs did not run.
- Fixed: with several chats open on one codebase, each ran the same scheduled job. Only the first chat runs them now.
- Carries Light Code 0.109.0, where `@` always finds the file you mean in a large codebase.

## 0.5.0

- **Renamed to Sun Code.** Install `@chosengeneration/sun-code` and run `sun-code`. Your codebases, chats and credentials move across from Sun Light Code on first start. Uninstall the old package with `npm uninstall -g @chosengeneration/sun-light-code`.
- **Settings → Environment**: a startup script (.cmd, .bat or .ps1) whose variables and PATH changes reach every codebase's agents; folders put in front of PATH; variables with plain values or saved credentials.
- **Reports open in Sun**: Markdown and HTML reports in Sun's own viewer, from a notification or a codebase's Reports… list. HTML reports keep their styling; scripts and remote content are blocked.
- **Copy, move and zip** with the Rust helper: `transfer_files` and `archive_files`, which always ask and show exactly what will be copied, moved, replaced or extracted.
- **Exporting credentials**: choose which ones; nothing is ticked to begin with.
- Carries Light Code 0.108.0: code highlighted as in VS Code, white text on teal, a Review icon of its own.

## 0.4.0

- **Several chats per codebase.** Tabs above the chat: + (or Ctrl+T) opens another chat on the same codebase — its own agent, working at the same time, with the same settings and keys. Rename with a double-click, close with × or Ctrl+W. The sidebar shows how many are working.
- **Safe in parallel**: an edit is refused when the file changed since that chat read it, and Rollback undoes only the files that chat changed.
- **Language servers**: after every edit the agent sees the errors its change produced, for every language with a server installed on this machine.
- Carries Light Code 0.107.0.

## 0.3.0

- **Reach beyond the codebase** (Settings, on by default): read any drive or shared folder; write anywhere, asking every time outside the codebase, with the diff and a warning that Rollback cannot undo it. Keys, passwords and Windows folders stay off-limits.
- **Parallel Rust file tools**: find files across drives and shares, summarise folders, find duplicates, read many files at once, and work through huge logs and CSV/Excel files part by part.
- Carries Light Code 0.106.0.

## 0.2.1

- Carries Light Code 0.105.0.
- Credentials → **From IntelliJ / PyCharm** brings in the keys Light Code keeps for those IDEs on this computer, by name, after you confirm.

## 0.2.0

- Credentials: save keys and passwords once, by name, and pick them in any codebase's settings; changing one updates everything that uses it. Values are never shown again.
- Keys are encrypted for your Windows account (DPAPI); existing keys are moved in automatically.
- VS Code can hand its keys over: run **Light Code: Share API keys with Sun Light Code** while Sun is open.
- Export and import credentials in a passphrase-encrypted file, for another computer or a colleague.

## 0.1.1

- The Variables tab in each codebase shows only your own variables; the administrator sections belong to a shared server and are no longer shown. Carries Light Code 0.103.0.

## 0.1.0

- First release: every codebase in one Windows window, each with its own Light Code agent working in parallel. Link, copy or start a codebase's Light Code settings; Windows notifications; idle codebases sleep to free memory; Sun's theme and accent apply to every chat, and a codebase may keep its own accent. Carries Light Code 0.102.0.
