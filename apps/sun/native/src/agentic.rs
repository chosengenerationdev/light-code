//! The agentic workspace: a codebase whose agent takes its work from a Jira project
//! (`packages/core/src/agentic/workspace.ts` holds the design).
//!
//! Fire Code keeps the queue - when to look, what was found, who it is waiting for, at most N at once - and the
//! branch folders and tabs. It makes no network call (invariant 2): the codebase's first chat, the **master** chat,
//! reads Jira and Bitbucket on its request over the private line every chat already has (stdin, and
//! `light-code-monitor:` stdout lines). Branches are made in Bitbucket by the master chat's host, once the user
//! approved the work; Fire Code then fetches the branch and opens a chat working in its own folder.
//!
//! Everything is kept in `projects/<id>/agentic.json`: the settings and the board, written whole.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use wry::WebView;

use crate::{branches, send, state, system, App, Phase, UserEvent};

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Repo {
    pub project: String,
    pub repo: String,
    pub host: String,
}

/// A skill chosen in the settings: this codebase's own (with its file) or a colleague's from the team pool (no file
/// here - the agent reads it with search_team_skills).
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct SkillRef {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub owner: Option<String>,
}

impl SkillRef {
    fn cleaned(mut self, what: &str) -> Result<Option<SkillRef>, String> {
        self.name = self.name.trim().to_string();
        self.path = blank_none(self.path).map(|p| p.trim_matches('"').to_string());
        self.owner = blank_none(self.owner);
        if self.name.is_empty() {
            return Ok(None);
        }
        if let Some(path) = &self.path {
            if !Path::new(path).is_file() {
                return Err(format!("The {what} \"{}\" points at {path}, which no longer exists. Search and choose it again.", self.name));
            }
        }
        Ok(Some(self))
    }
}

/// The four kinds of work, as core's `WORK_KINDS`.
pub const WORK_KINDS: [&str; 4] = ["new", "enhancement", "bug", "support"];

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Config {
    pub enabled: bool,
    /// The setup's name, given by the user so the team can reuse it (shared through OpenSearch by the master host).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub jira_project: String,
    pub who: String,
    pub statuses: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extra_jql: Option<String>,
    pub poll_seconds: u32,
    pub max_active: u32,
    /// How things are built here and what is feasible - read before every assessment.
    pub project_skill: SkillRef,
    /// What happens once work is finished: deploying, or replying to the requester for support.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub final_skill: Option<SkillRef>,
    /// The user's own instructions added to the project skill (asked for: "add more instructions apart from given skills").
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_skill_extra: Option<String>,
    /// The user's own instructions added to the final steps.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub final_skill_extra: Option<String>,
    /// A strategy (the library's id) for each kind of work; the start-work form preselects it.
    pub strategies: std::collections::BTreeMap<String, String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub work_type_field: Option<String>,
    pub new_values: Vec<String>,
    pub enhancement_values: Vec<String>,
    pub bug_values: Vec<String>,
    pub support_values: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status_in_progress: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status_needs_info: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status_in_review: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status_done: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base_branch: Option<String>,
    /// Jira number field for the tokens a finished issue took (an id or a name).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub token_field: Option<String>,
    /// Jira text field for the detail by model and agent (JSON), or the OpenSearch record's id.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub token_detail_field: Option<String>,
    /// Ask before starting each issue - always true: kept in the file so nobody reads its absence as "no".
    pub ask_first: bool,
    pub repo: Repo,
    /// A JupyterHub codebase (set by Fire Code, never by the window): no Bitbucket, no branches - each issue's chat works
    /// on the hub codebase itself and its edits are saved to the hub as they land.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub hub: bool,
}

impl Default for Config {
    fn default() -> Config {
        Config {
            enabled: false,
            name: None,
            jira_project: String::new(),
            who: "meOrUnassigned".into(),
            statuses: vec!["Ready for Work".into()],
            extra_jql: None,
            poll_seconds: 120,
            max_active: 2,
            project_skill: SkillRef::default(),
            final_skill: None,
            project_skill_extra: None,
            final_skill_extra: None,
            strategies: std::collections::BTreeMap::new(),
            work_type_field: None,
            new_values: Vec::new(),
            enhancement_values: Vec::new(),
            bug_values: Vec::new(),
            support_values: Vec::new(),
            status_in_progress: Some("In Progress".into()),
            status_needs_info: None,
            status_in_review: None,
            status_done: None,
            base_branch: None,
            token_field: None,
            token_detail_field: None,
            ask_first: true,
            repo: Repo::default(),
            hub: false,
        }
    }
}

fn blank_none(value: Option<String>) -> Option<String> {
    value.map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
}

fn clean_list(values: Vec<String>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for v in values.iter().flat_map(|v| v.split(',')) {
        let v = v.trim().to_string();
        if !v.is_empty() && !out.iter().any(|o| o.eq_ignore_ascii_case(&v)) {
            out.push(v);
        }
    }
    out
}

impl Config {
    /// The settings as they will be kept, or the first thing wrong with them, as a sentence.
    pub fn cleaned(mut self) -> Result<Config, String> {
        self.jira_project = self.jira_project.trim().to_uppercase();
        if self.jira_project.is_empty() || !self.jira_project.chars().next().map(|c| c.is_ascii_alphabetic()).unwrap_or(false) || !self.jira_project.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            return Err("Choose the Jira project (its key, such as PROJ).".into());
        }
        if !matches!(self.who.as_str(), "me" | "unassigned" | "meOrUnassigned" | "anyone") {
            self.who = "meOrUnassigned".into();
        }
        self.statuses = clean_list(self.statuses);
        if self.statuses.is_empty() {
            return Err("Name at least one status that means \"ready for the agent\", such as Ready for Work.".into());
        }
        self.extra_jql = blank_none(self.extra_jql);
        self.poll_seconds = self.poll_seconds.clamp(30, 3600);
        self.max_active = self.max_active.clamp(1, 20);
        match self.project_skill.clone().cleaned("project skill")? {
            Some(skill) => self.project_skill = skill,
            None => return Err("Choose the project skill - it tells the agent how work is done here and what is feasible. Search for it, or create one from the template.".into()),
        }
        self.final_skill = match self.final_skill.take() {
            Some(skill) => skill.cleaned("final steps skill")?,
            None => None,
        };
        self.name = blank_none(self.name.take()).map(|n| n.lines().next().unwrap_or("").chars().take(80).collect::<String>()).filter(|n| !n.is_empty());
        // Free text, capped: it goes into every assessment and work order.
        let extra = |v: Option<String>| blank_none(v).map(|v| v.chars().take(8000).collect::<String>());
        self.project_skill_extra = extra(self.project_skill_extra.take());
        self.final_skill_extra = extra(self.final_skill_extra.take());
        // Only the four kinds, each naming a strategy; "none" is the absence of an entry.
        self.strategies = std::mem::take(&mut self.strategies)
            .into_iter()
            .map(|(k, v)| (k.trim().to_string(), v.trim().to_string()))
            .filter(|(k, v)| WORK_KINDS.contains(&k.as_str()) && !v.is_empty() && !v.starts_with("__"))
            .collect();
        self.work_type_field = blank_none(self.work_type_field);
        self.new_values = clean_list(self.new_values);
        self.enhancement_values = clean_list(self.enhancement_values);
        self.bug_values = clean_list(self.bug_values);
        self.support_values = clean_list(self.support_values);
        self.status_in_progress = blank_none(self.status_in_progress);
        self.status_needs_info = blank_none(self.status_needs_info);
        self.status_in_review = blank_none(self.status_in_review);
        self.status_done = blank_none(self.status_done);
        self.base_branch = blank_none(self.base_branch);
        self.token_field = blank_none(self.token_field);
        self.token_detail_field = blank_none(self.token_detail_field);
        self.ask_first = true;
        Ok(self)
    }
}

/// One issue on the board.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Item {
    pub key: String,
    pub summary: String,
    #[serde(rename = "type")]
    pub issue_type: String,
    pub status: String,
    pub kind: String,
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub priority: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub assignee: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub work_value: Option<String>,
    /// new · assessing · asking (the start-work form is waiting for you) · undecided · later · working · needsInfo · review · done · cannot · declined · blocked
    pub phase: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chat: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub branch: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub link: Option<String>,
    /// The strategy the user chose on the start-work form, by name.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub strategy: Option<String>,
    /// "Start after X is merged": the issue it waits for (phase `waiting`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub waits_for: Option<String>,
    /// Its branch's pull request as Bitbucket last said.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pr: Option<PrInfo>,
    /// The files its chat said it will change, and how (`agentic_coordinate` claim).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub intents: Vec<Intent>,
    /// A taken issue: whether it has left the queue since it was taken. Absent on boards saved before this was kept.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub left_queue: Option<bool>,
    pub found_at: u64,
    pub updated_at: u64,
}

impl Item {
    /// What the host is sent about it: the fields core's `AgenticItem` has.
    fn wire(&self) -> Value {
        let mut v = json!({ "key": self.key, "summary": self.summary, "type": self.issue_type, "status": self.status, "kind": self.kind, "url": self.url });
        if let Some(p) = &self.priority {
            v["priority"] = json!(p);
        }
        if let Some(a) = &self.assignee {
            v["assignee"] = json!(a);
        }
        if let Some(w) = &self.work_value {
            v["workValue"] = json!(w);
        }
        v
    }
}

/// A branch's pull request: OPEN, MERGED or DECLINED, and whether it conflicts with the base branch now.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct PrInfo {
    pub id: u64,
    pub url: String,
    pub state: String,
    pub conflicted: bool,
    pub to: String,
}

/// What a look at the pull requests changed, for the board's notifications.
#[derive(Debug, Default, PartialEq)]
pub struct PrNews {
    /// Merged since the last look: done, and what waited for them is queued again.
    pub merged: Vec<String>,
    /// Started to conflict with the base branch since the last look.
    pub conflicted: Vec<String>,
    /// Issues queued again because what they waited for was merged.
    pub released: Vec<String>,
}

/// Phases that hold one of the "at most N at a time" places.
fn is_active(phase: &str) -> bool {
    matches!(phase, "assessing" | "asking" | "working")
}

/// Phases whose branch is still being changed (or may be, once its pull request is reviewed): what another branch's
/// change can clash with.
fn is_changing(phase: &str) -> bool {
    matches!(phase, "working" | "review" | "blocked" | "needsInfo")
}

/// A file a chat said it will change, and how - so a chat touching the same file can see what is meant.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Intent {
    pub file: String,
    pub change: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct TalkMessage {
    pub from: String,
    /// notice (Fire Code) · message · propose · accept · decided (the user)
    pub kind: String,
    pub text: String,
    pub at: u64,
}

/// Two issues' chats settling how they share files: open → proposed → agreed, or stuck, when the user decides.
/// One per pair of issues; `a` and `b` are the keys in order.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Talk {
    pub a: String,
    pub b: String,
    pub files: Vec<String>,
    /// open · proposed · agreed · stuck
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub terms: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub proposed_by: Option<String>,
    /// The issue whose chat accepted, or "you".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub decided_by: Option<String>,
    /// Proposals since it was last settled.
    pub rounds: u32,
    pub messages: Vec<TalkMessage>,
    /// Messages up to here belong to an earlier, settled round.
    pub settled: usize,
    /// Files Fire Code pointed out from git, so each is said once.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub noticed: Vec<String>,
    pub updated_at: u64,
}

/// Proposals a pair may trade before it goes to the user; messages of any kind before it does.
pub const MAX_ROUNDS: u32 = 3;
pub const MAX_MESSAGES: usize = 10;

impl Talk {
    pub fn involves(&self, key: &str) -> bool {
        self.a.eq_ignore_ascii_case(key) || self.b.eq_ignore_ascii_case(key)
    }
    fn add_files(&mut self, files: &[String]) {
        for f in files {
            if !self.files.iter().any(|have| same_file(have, f)) {
                self.files.push(f.clone());
            }
        }
        self.files.truncate(100);
    }
}

/// A path as git and the agents write it: forward slashes, no leading "./".
pub fn clean_file(path: &str) -> String {
    let mut p = path.trim().trim_matches('"').replace('\\', "/");
    while let Some(rest) = p.strip_prefix("./") {
        p = rest.to_string();
    }
    p
}

fn same_file(a: &str, b: &str) -> bool {
    clean_file(a).eq_ignore_ascii_case(&clean_file(b))
}

/// What a message changed in a talk, for Fire Code to pass on.
#[derive(Debug, Clone, PartialEq)]
pub struct Said {
    pub talk: Talk,
    /// Went past the limit with this message: the user decides now.
    pub stuck_now: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Board {
    pub config: Option<Config>,
    pub items: Vec<Item>,
    pub last_poll: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub jql: Option<String>,
    /// Unassigned issues are wanted and none are in the queue: `{ text, statuses }` from the host.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unassigned: Option<Value>,
    /// Chats of issues changing the same files, agreeing how.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub talks: Vec<Talk>,
    /// More master chats, opened when a new issue came while the master chat was busy (asked for: "if first chat is
    /// busy, it should automatically use next chat to get user attention"). Each has the master's part: it assesses an
    /// issue and asks you with the start-work form. Kept and reused; a chat closed since is dropped.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub helpers: Vec<String>,
    /// Every issue completed, for the report: kept when its card is removed, pruned, or the issue comes back.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub completed: Vec<Completed>,
}

/// One issue finished, and when.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Completed {
    pub key: String,
    pub summary: String,
    pub url: String,
    pub at: u64,
}

const KEEP_COMPLETED: usize = 5000;
/// The most issues one report covers, newest first: each is read from Jira and summarised by the model.
pub const REPORT_MAX: usize = 300;

/// The board's rows with what the report's JQL found, each issue once, and how many did not fit. An issue on both keeps
/// the board's time, which is when the agent finished it. With the board's rows: newest first, those not resolved last.
/// The JQL alone: in the order Jira gave, which is the JQL's own ORDER BY.
pub fn add_found(board: Vec<Value>, data: &Value) -> (Vec<Value>, usize) {
    let found = data.get("issues").and_then(Value::as_array).cloned().unwrap_or_default();
    let total = data.get("total").and_then(Value::as_u64).unwrap_or(0) as usize;
    let unread = total.saturating_sub(found.len());
    let sort = !board.is_empty();
    let mut rows = board;
    for issue in found {
        match rows.iter_mut().find(|r| r["key"] == issue["key"]) {
            Some(row) => row["status"] = issue["status"].clone(),
            None => rows.push(issue),
        }
    }
    if sort {
        rows.sort_by_key(|r| std::cmp::Reverse(r["completedAt"].as_u64().unwrap_or(0)));
    }
    let left_out = rows.len().saturating_sub(REPORT_MAX) + unread;
    rows.truncate(REPORT_MAX);
    (rows, left_out)
}

/// At most this many extra master chats per codebase.
pub const MAX_HELPERS: usize = 3;

/// A master chat as it is now, for choosing where the next issue is assessed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Seat {
    /// Up, idle, assessing nothing.
    Free,
    /// Up and busy: you are talking to it, it is assessing, or the form waits for you.
    Busy,
    Starting,
    /// Stopped by a crash: left for Restart, never used.
    Failed,
    /// Not running (asleep, or never started).
    Asleep,
}

#[derive(Debug, PartialEq)]
pub enum MasterChoice {
    Master,
    Helper(usize),
    /// Start this extra master chat; it takes the issue once it is up.
    Start(usize),
    /// Open a new extra master chat; it takes the issue once it is up.
    Open,
    Wait,
}

/// Where the next issue is assessed (asked for: "if first chat is busy, it should automatically use next chat to get user
/// attention"): the master chat when free; else an extra one that is free; else one on its way up is waited for, an
/// asleep one started, or - all of them busy - a new one opened, up to `MAX_HELPERS`. A master chat not up at all is not
/// busy: the poll starts it and the issue waits for it.
pub fn choose_master(master: Seat, helpers: &[Seat]) -> MasterChoice {
    match master {
        Seat::Free => return MasterChoice::Master,
        Seat::Busy => {}
        _ => return MasterChoice::Wait,
    }
    if let Some(at) = helpers.iter().position(|s| *s == Seat::Free) {
        return MasterChoice::Helper(at);
    }
    if helpers.contains(&Seat::Starting) {
        return MasterChoice::Wait;
    }
    if let Some(at) = helpers.iter().position(|s| *s == Seat::Asleep) {
        return MasterChoice::Start(at);
    }
    if helpers.len() < MAX_HELPERS {
        MasterChoice::Open
    } else {
        MasterChoice::Wait
    }
}

impl Board {
    fn enabled(&self) -> Option<&Config> {
        self.config.as_ref().filter(|c| c.enabled)
    }

    /// Notes an issue as completed, for the report. Called when it becomes done, not again while it stays done.
    fn note_completed(&mut self, key: &str, at: u64) {
        let Some(item) = self.item(key) else { return };
        let done = Completed { key: item.key.clone(), summary: item.summary.clone(), url: item.url.clone(), at };
        self.completed.push(done);
        if self.completed.len() > KEEP_COMPLETED {
            let extra = self.completed.len() - KEEP_COMPLETED;
            self.completed.drain(..extra);
        }
    }

    /// Issues already done on a board from before completions were kept: their card's last change is when.
    fn adopt_completed(&mut self) {
        let known: Vec<(String, u64)> = self.items.iter().filter(|i| i.phase == "done" && !self.completed.iter().any(|c| c.key == i.key)).map(|i| (i.key.clone(), i.updated_at)).collect();
        for (key, at) in known {
            self.note_completed(&key, at);
        }
    }

    /// What was completed from `from` up to (not including) `until`, newest first, each issue once - at its latest
    /// completion in the range. `reopened`: it is on the board again and not done.
    pub fn completed_between(&self, from: u64, until: u64) -> Vec<Value> {
        let mut found: Vec<&Completed> = Vec::new();
        let mut in_range: Vec<&Completed> = self.completed.iter().filter(|c| c.at >= from && c.at < until).collect();
        in_range.sort_by(|a, b| b.at.cmp(&a.at));
        for done in in_range {
            if !found.iter().any(|f| f.key == done.key) {
                found.push(done);
            }
        }
        found
            .into_iter()
            .map(|c| json!({ "key": c.key, "summary": c.summary, "url": c.url, "completedAt": c.at, "reopened": self.item(&c.key).map(|i| i.phase != "done").unwrap_or(false) }))
            .collect()
    }

    /// Takes in what Jira answered. New issues join as `new`; one that went back to a ready status after we left it
    /// (needs info, review, done, blocked) joins again; one waiting to be assessed that is no longer ready leaves.
    /// The keys that are new to the board.
    pub fn merge(&mut self, issues: &[Value], now: u64) -> Vec<String> {
        let mut added = Vec::new();
        let mut seen: Vec<String> = Vec::new();
        for issue in issues {
            let Some(key) = issue.get("key").and_then(Value::as_str) else { continue };
            let key = key.to_uppercase();
            seen.push(key.clone());
            let text = |k: &str| issue.get(k).and_then(Value::as_str).map(str::to_string);
            let fresh = Item {
                key: key.clone(),
                summary: text("summary").unwrap_or_default(),
                issue_type: text("type").unwrap_or_default(),
                status: text("status").unwrap_or_default(),
                kind: text("kind").unwrap_or_else(|| "unknown".into()),
                url: text("url").unwrap_or_default(),
                priority: text("priority"),
                assignee: text("assignee"),
                work_value: text("workValue"),
                phase: "new".into(),
                found_at: now,
                updated_at: now,
                ..Item::default()
            };
            match self.items.iter_mut().find(|i| i.key == key) {
                Some(item) => {
                    item.summary = fresh.summary;
                    item.issue_type = fresh.issue_type;
                    item.status = fresh.status;
                    item.url = fresh.url;
                    item.priority = fresh.priority;
                    item.assignee = fresh.assignee;
                    item.work_value = fresh.work_value;
                    if item.phase == "new" || item.phase == "undecided" {
                        item.kind = fresh.kind;
                    }
                    // Taken by somebody and given back: it left the queue and is in it again. Without having left, Jira's
                    // search is only behind, and assessing it again would find it taken again.
                    let given_back = item.phase == "taken" && item.left_queue != Some(false);
                    if given_back || matches!(item.phase.as_str(), "needsInfo" | "review" | "done" | "blocked") {
                        item.left_queue = None;
                        item.note = Some(format!("Back in \"{}\" - it will be assessed again.", item.status));
                        item.phase = "new".into();
                        item.updated_at = now;
                        added.push(key.clone());
                    }
                }
                None => {
                    added.push(key.clone());
                    self.items.push(fresh);
                }
            }
        }
        for item in self.items.iter_mut().filter(|i| i.phase == "taken" && !seen.contains(&i.key)) {
            item.left_queue = Some(true);
        }
        self.items.retain(|i| i.phase != "new" || seen.contains(&i.key));
        // Bounded: the oldest finished ones go first.
        while self.items.len() > 300 {
            let Some(at) = self
                .items
                .iter()
                .enumerate()
                .filter(|(_, i)| matches!(i.phase.as_str(), "done" | "declined" | "cannot"))
                .min_by_key(|(_, i)| i.updated_at)
                .map(|(at, _)| at)
            else {
                break;
            };
            self.items.remove(at);
        }
        added
    }

    pub fn active(&self) -> usize {
        self.items.iter().filter(|i| is_active(&i.phase)).count()
    }

    /// The issues whose pull requests are worth asking Bitbucket about: those with a branch that is not finished.
    pub fn tracked_branches(&self) -> Vec<Value> {
        self.items
            .iter()
            .filter(|i| i.branch.is_some() && !matches!(i.phase.as_str(), "done" | "declined" | "cannot" | "taken"))
            .map(|i| json!({ "key": i.key, "branch": i.branch }))
            .collect()
    }

    /// Takes in what Bitbucket said about the branches' pull requests. A merge finishes the issue and queues again
    /// what waited for it ("start after X is merged"); a pull request that starts to conflict is said once.
    pub fn take_prs(&mut self, prs: &[Value], now: u64) -> PrNews {
        let mut news = PrNews::default();
        let mut finished: Vec<String> = Vec::new();
        for pr in prs {
            let Some(key) = pr.get("key").and_then(Value::as_str) else { continue };
            let Ok(info) = serde_json::from_value::<PrInfo>(pr.clone()) else { continue };
            let Some(item) = self.item_mut(key) else { continue };
            let was_conflicted = item.pr.as_ref().map(|p| p.conflicted && p.state == "OPEN").unwrap_or(false);
            if info.state == "MERGED" && item.phase != "done" {
                item.phase = "done".into();
                item.note = Some(format!("Pull request #{} was merged into {}.", info.id, if info.to.is_empty() { "the base branch" } else { info.to.as_str() }));
                item.updated_at = now;
                news.merged.push(item.key.clone());
                finished.push(item.key.clone());
            } else if info.state == "DECLINED" && item.pr.as_ref().map(|p| p.state.as_str()) != Some("DECLINED") {
                item.note = Some(format!("Pull request #{} was declined.", info.id));
                item.updated_at = now;
            } else if info.state == "OPEN" && info.conflicted && !was_conflicted {
                item.note = Some(format!(
                    "Its pull request now conflicts with {} - another change was merged first. Ask its chat to resolve it.",
                    if info.to.is_empty() { "the base branch" } else { info.to.as_str() }
                ));
                item.updated_at = now;
                news.conflicted.push(item.key.clone());
            }
            item.pr = Some(info);
        }
        for key in finished {
            self.note_completed(&key, now);
        }
        news.released = self.release_waiting(&news.merged, now);
        news
    }

    /// Issues waiting for one of `finished` go back in the queue, to be assessed again on the merged code.
    pub fn release_waiting(&mut self, finished: &[String], now: u64) -> Vec<String> {
        let mut released = Vec::new();
        for item in self.items.iter_mut() {
            let waits = item.waits_for.clone().unwrap_or_default();
            if item.phase == "waiting" && finished.iter().any(|k| k.eq_ignore_ascii_case(&waits)) {
                item.phase = "new".into();
                item.waits_for = None;
                item.note = Some(format!("{waits} was merged - assessed again, on the merged code."));
                item.updated_at = now;
                released.push(item.key.clone());
            }
        }
        released
    }

    /// The next issue to assess: the oldest `new` one (Jira's order - priority first - is kept on insertion).
    pub fn next_new(&self) -> Option<&Item> {
        self.items.iter().find(|i| i.phase == "new")
    }

    fn item_mut(&mut self, key: &str) -> Option<&mut Item> {
        self.items.iter_mut().find(|i| i.key.eq_ignore_ascii_case(key))
    }

    fn item(&self, key: &str) -> Option<&Item> {
        self.items.iter().find(|i| i.key.eq_ignore_ascii_case(key))
    }

    /// The issue a chat works on (never the master chat's support work).
    pub fn item_of_chat(&self, chat: &str) -> Option<&Item> {
        self.items.iter().find(|i| i.chat.as_deref() == Some(chat) && i.kind != "support")
    }

    pub fn talk(&self, x: &str, y: &str) -> Option<&Talk> {
        self.talks.iter().find(|t| t.involves(x) && t.involves(y))
    }

    fn talk_mut(&mut self, x: &str, y: &str, now: u64) -> &mut Talk {
        let at = match self.talks.iter().position(|t| t.involves(x) && t.involves(y)) {
            Some(at) => at,
            None => {
                let (a, b) = if x.to_uppercase() <= y.to_uppercase() { (x, y) } else { (y, x) };
                self.talks.push(Talk { a: a.to_uppercase(), b: b.to_uppercase(), status: "open".into(), updated_at: now, ..Talk::default() });
                self.talks.len() - 1
            }
        };
        &mut self.talks[at]
    }

    /// Every file an issue's branch is changing or said it will: its claim (with how) and what git shows.
    fn files_of(&self, key: &str, inflight: &[Value]) -> Vec<(String, Option<String>)> {
        let mut out: Vec<(String, Option<String>)> = Vec::new();
        if let Some(item) = self.item(key) {
            for intent in &item.intents {
                out.push((intent.file.clone(), Some(intent.change.clone())));
            }
        }
        if let Some(entry) = inflight.iter().find(|e| e.get("key").and_then(Value::as_str).map(|k| k.eq_ignore_ascii_case(key)).unwrap_or(false)) {
            for f in entry.get("files").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str) {
                if !out.iter().any(|(have, _)| same_file(have, f)) {
                    out.push((clean_file(f), None));
                }
            }
        }
        out
    }

    /// Issues whose branches change any of `files` too, with how each said it changes them and what was agreed.
    pub fn overlaps(&self, key: &str, files: &[String], inflight: &[Value]) -> Vec<Value> {
        let mut out = Vec::new();
        for other in self.items.iter().filter(|i| !i.key.eq_ignore_ascii_case(key) && is_changing(&i.phase) && i.branch.is_some()) {
            let theirs = self.files_of(&other.key, inflight);
            let common: Vec<Value> = files
                .iter()
                .filter_map(|f| theirs.iter().find(|(t, _)| same_file(t, f)).map(|(t, change)| json!({ "file": t, "theirChange": change })))
                .collect();
            if common.is_empty() {
                continue;
            }
            let mut entry = json!({ "key": other.key, "summary": other.summary, "branch": other.branch, "files": common });
            if let Some(talk) = self.talk(key, &other.key) {
                entry["talk"] = json!({ "status": talk.status, "terms": talk.terms, "proposedBy": talk.proposed_by });
            }
            out.push(entry);
        }
        out
    }

    /// A chat says which files it will change and how. Its claim replaces the last one; the answer is who else
    /// changes any of them.
    pub fn claim(&mut self, key: &str, intents: Vec<Intent>, inflight: &[Value], now: u64) -> Result<Vec<Value>, String> {
        let mut clean: Vec<Intent> = Vec::new();
        for intent in intents {
            let file = clean_file(&intent.file);
            if file.is_empty() || clean.iter().any(|have| same_file(&have.file, &file)) {
                continue;
            }
            clean.push(Intent { file, change: intent.change.trim().chars().take(300).collect() });
        }
        clean.truncate(60);
        let item = self.item_mut(key).ok_or_else(|| format!("{key} is not on this workspace's board."))?;
        if !is_changing(&item.phase) {
            return Err(format!("{key} is \"{}\" on the board - it is not being worked on.", item.phase));
        }
        item.intents = clean.clone();
        item.updated_at = now;
        let files: Vec<String> = clean.iter().map(|i| i.file.clone()).collect();
        let found = self.overlaps(key, &files, inflight);
        for entry in &found {
            let Some(other) = entry.get("key").and_then(Value::as_str) else { continue };
            let common: Vec<String> = entry.get("files").and_then(Value::as_array).into_iter().flatten().filter_map(|f| f.get("file").and_then(Value::as_str)).map(str::to_string).collect();
            let talk = self.talk_mut(key, other, now);
            talk.add_files(&common);
        }
        Ok(found)
    }

    /// One message between two issues' chats: a plain message, a proposal of terms, or accepting the other's proposal.
    /// Past `MAX_ROUNDS` proposals or `MAX_MESSAGES` messages the pair is stuck, and the user decides.
    pub fn say(&mut self, from: &str, to: &str, kind: &str, text: &str, files: &[String], now: u64) -> Result<Said, String> {
        if from.eq_ignore_ascii_case(to) {
            return Err("That is this chat's own issue.".into());
        }
        let target = self.item(to).ok_or_else(|| format!("{to} is not on this workspace's board."))?;
        if !is_changing(&target.phase) || target.chat.is_none() {
            return Err(format!("{to} is \"{}\" on the board - no chat is working on it to answer.", target.phase));
        }
        if self.item(from).is_none() {
            return Err(format!("{from} is not on this workspace's board."));
        }
        let text: String = text.trim().chars().take(3000).collect();
        let files: Vec<String> = files.iter().map(|f| clean_file(f)).filter(|f| !f.is_empty()).take(40).collect();
        let talk = self.talk_mut(from, to, now);
        if talk.status == "stuck" {
            return Err(format!("You and {to} could not agree, so the user decides. Do not change the files in question ({}) until they do.", talk.files.join(", ")));
        }
        let mut stuck_now = false;
        match kind {
            "message" => {
                if text.is_empty() {
                    return Err("Say something.".into());
                }
            }
            "propose" => {
                if text.is_empty() {
                    return Err("A proposal needs its terms: who changes what in which file, and in which order.".into());
                }
                if talk.status == "agreed" {
                    // Reopened: a new round of its own.
                    talk.rounds = 0;
                    talk.settled = talk.messages.len();
                }
                talk.rounds += 1;
                talk.status = "proposed".into();
                talk.proposed_by = Some(from.to_uppercase());
                talk.terms = Some(text.clone());
                talk.decided_by = None;
            }
            "accept" => {
                if talk.status != "proposed" || talk.proposed_by.as_deref().map(|p| p.eq_ignore_ascii_case(from)).unwrap_or(true) {
                    return Err(format!("There is no proposal from {to} to accept. Propose terms yourself instead."));
                }
                talk.status = "agreed".into();
                talk.decided_by = Some(from.to_uppercase());
            }
            other => return Err(format!("\"{other}\" is not something to say.")),
        }
        talk.add_files(&files);
        talk.messages.push(TalkMessage { from: from.to_uppercase(), kind: kind.into(), text, at: now });
        talk.messages.truncate(200);
        if talk.status == "agreed" {
            talk.settled = talk.messages.len();
        } else if talk.rounds > MAX_ROUNDS || talk.messages.len().saturating_sub(talk.settled) > MAX_MESSAGES {
            talk.status = "stuck".into();
            stuck_now = true;
        }
        talk.updated_at = now;
        Ok(Said { talk: talk.clone(), stuck_now })
    }

    /// The user settles it: their words are the terms, for both chats.
    pub fn decide(&mut self, x: &str, y: &str, terms: &str, now: u64) -> Result<Talk, String> {
        let terms: String = terms.trim().chars().take(3000).collect();
        if terms.is_empty() {
            return Err("Say what each one does.".into());
        }
        let talk = self.talk_mut(x, y, now);
        talk.status = "agreed".into();
        talk.terms = Some(terms.clone());
        talk.decided_by = Some("you".into());
        talk.messages.push(TalkMessage { from: "you".into(), kind: "decided".into(), text: terms, at: now });
        talk.settled = talk.messages.len();
        talk.rounds = 0;
        talk.updated_at = now;
        Ok(talk.clone())
    }

    /// From what git shows: pairs of issues changing the same files that their chats have not settled - each file said
    /// once, to the chat that started later (it adapts to work already under way). (later key, earlier key, files).
    pub fn unsettled(&mut self, inflight: &[Value], now: u64) -> Vec<(String, String, Vec<String>)> {
        let working: Vec<(String, Option<String>)> = self.items.iter().filter(|i| is_changing(&i.phase) && i.branch.is_some()).map(|i| (i.key.clone(), i.chat.clone())).collect();
        let order = |chat: &Option<String>| chat.as_deref().and_then(|c| c.rsplit('~').next()).and_then(|n| n.parse::<u64>().ok()).unwrap_or(0);
        let mut out = Vec::new();
        for (i, (x, x_chat)) in working.iter().enumerate() {
            for (y, y_chat) in working.iter().skip(i + 1) {
                let xs: Vec<String> = self.files_of(x, inflight).into_iter().map(|(f, _)| f).collect();
                let ys: Vec<String> = self.files_of(y, inflight).into_iter().map(|(f, _)| f).collect();
                let common: Vec<String> = xs.into_iter().filter(|f| ys.iter().any(|g| same_file(f, g))).collect();
                if common.is_empty() {
                    continue;
                }
                let (later, earlier) = if order(x_chat) >= order(y_chat) { (x.clone(), y.clone()) } else { (y.clone(), x.clone()) };
                let talk = self.talk_mut(x, y, now);
                if talk.status == "stuck" {
                    continue;
                }
                let new: Vec<String> = common.into_iter().filter(|f| !talk.files.iter().chain(talk.noticed.iter()).any(|t| same_file(t, f))).collect();
                if new.is_empty() {
                    continue;
                }
                talk.noticed.extend(new.iter().cloned());
                talk.add_files(&new);
                talk.updated_at = now;
                out.push((later, earlier, new));
            }
        }
        out
    }

    /// Talks no longer between two issues being worked on are put away after a week.
    fn prune_talks(&mut self, now: u64) {
        let live: Vec<String> = self.items.iter().filter(|i| is_changing(&i.phase)).map(|i| i.key.to_uppercase()).collect();
        self.talks.retain(|t| (live.contains(&t.a) && live.contains(&t.b)) || now.saturating_sub(t.updated_at) < 7 * 24 * 3600 * 1000);
    }
}

/// A path inside a codebase's old folder, moved to where the codebase is now; any other path as it was.
pub fn follow_folder(path: &str, old_root: &str, new_root: &str) -> String {
    let separators: &[char] = &['\\', '/'];
    let old = old_root.trim_end_matches(separators);
    if old.is_empty() || new_root.is_empty() || path.len() <= old.len() || !path.is_char_boundary(old.len()) {
        return path.to_string();
    }
    let (head, rest) = path.split_at(old.len());
    if !head.eq_ignore_ascii_case(old) || !rest.starts_with(separators) {
        return path.to_string();
    }
    format!("{}{rest}", new_root.trim_end_matches(separators))
}

/// `https://host/scm/PROJ/repo.git`, `ssh://git@host:7999/proj/repo.git` or `git@host:proj/repo.git`.
pub fn parse_origin(url: &str) -> Option<Repo> {
    let url = url.trim();
    let (host, path) = if let Some(rest) = url.strip_prefix("https://").or_else(|| url.strip_prefix("http://")).or_else(|| url.strip_prefix("ssh://")) {
        let (authority, path) = rest.split_once('/')?;
        let host = authority.rsplit('@').next()?.split(':').next()?.to_string();
        (host, path.to_string())
    } else if let Some((left, path)) = url.split_once(':') {
        // scp-like: git@host:proj/repo.git (not a Windows drive letter: those have one letter before the colon)
        if left.len() <= 1 || left.contains('/') {
            return None;
        }
        (left.rsplit('@').next()?.to_string(), path.to_string())
    } else {
        return None;
    };
    let path = path.trim_end_matches('/');
    let path = path.strip_suffix(".git").unwrap_or(path);
    let parts: Vec<&str> = path.split('/').filter(|p| !p.is_empty()).collect();
    let (project, repo) = match parts.as_slice() {
        [.., "scm", project, repo] => (*project, *repo),
        [.., project, repo] => (*project, *repo),
        _ => return None,
    };
    if host.is_empty() || project.is_empty() || repo.is_empty() {
        return None;
    }
    let project = if project.starts_with('~') { project.to_string() } else { project.to_uppercase() };
    Some(Repo { project, repo: repo.to_string(), host: host.to_lowercase() })
}

fn url_host(url: &str) -> Option<String> {
    let rest = url.trim().strip_prefix("https://").or_else(|| url.trim().strip_prefix("http://"))?;
    let authority = rest.split('/').next()?;
    Some(authority.rsplit('@').next()?.split(':').next()?.to_lowercase())
}

/// What must be true before a codebase can become an agentic workspace, checked without the network.
#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Checks {
    pub jira: Option<String>,
    pub jira_problem: Option<String>,
    pub bitbucket: Option<String>,
    pub bitbucket_problem: Option<String>,
    pub origin: Option<String>,
    pub repo: Option<Repo>,
    pub origin_problem: Option<String>,
    /// A JupyterHub codebase: Bitbucket and a git origin are not needed (asked for: changes are made on the hub).
    pub hub: bool,
    pub ok: bool,
}

pub fn check(config_file: &str, folder: &str, hub: bool) -> Checks {
    let mut c = Checks::default();
    let config: Value = std::fs::read_to_string(config_file)
        .ok()
        .and_then(|t| serde_json::from_str(t.trim_start_matches('\u{feff}')).ok())
        .unwrap_or(Value::Null);
    let site = |name: &str| -> Result<String, String> {
        let block = config.get(name);
        let url = block.and_then(|b| b.get("baseUrl")).and_then(Value::as_str).unwrap_or("");
        if url.is_empty() {
            return Err("not set up".into());
        }
        if block.and_then(|b| b.get("enabled")) == Some(&Value::Bool(false)) {
            return Err("switched off".into());
        }
        // Bitbucket may sign in with git's own saved sign-in instead of a token.
        let via_git = block.and_then(|b| b.get("useGitCredentials")) == Some(&Value::Bool(true));
        if !via_git && block.and_then(|b| b.get("tokenRef")).and_then(Value::as_str).unwrap_or("").is_empty() {
            return Err(format!("{url} has no token saved (or, for Bitbucket, tick \"Use git's sign-in\")"));
        }
        Ok(url.to_string())
    };
    match site("jira") {
        Ok(url) => c.jira = Some(url),
        Err(why) => c.jira_problem = Some(format!("Jira is {why}. Set it up in this codebase's Settings → DevOps → Jira (site address and personal access token).")),
    }
    if config.get("jira").and_then(|j| j.get("readOnly")) == Some(&Value::Bool(true)) {
        c.jira_problem = Some("Jira is set to read-only access in Settings → DevOps, so the agent could not move issues or comment. Untick read-only first.".into());
    }
    c.hub = hub;
    if hub {
        // Changes are made directly on the hub: no branches or pull requests, so no Bitbucket and no git origin here.
        c.ok = c.jira_problem.is_none();
        return c;
    }
    match site("bitbucket") {
        Ok(url) => c.bitbucket = Some(url),
        Err(why) => c.bitbucket_problem = Some(format!("Bitbucket is {why}. Set it up in this codebase's Settings → DevOps → Bitbucket.")),
    }
    if config.get("bitbucket").and_then(|j| j.get("readOnly")) == Some(&Value::Bool(true)) {
        c.bitbucket_problem = Some("Bitbucket is set to read-only access in Settings → DevOps, so branches and pull requests could not be made. Untick read-only first.".into());
    }
    {
        let (ok, out) = crate::git::run_git(folder, &["remote", "get-url", "origin"], Duration::from_secs(10));
        let origin = out.lines().next().unwrap_or("").trim().to_string();
        if !ok || origin.is_empty() {
            c.origin_problem = Some("This folder has no git remote called origin. Clone it from Bitbucket, or add the remote: git remote add origin <Bitbucket clone URL>.".into());
        } else {
            match parse_origin(&origin) {
                None => c.origin_problem = Some(format!("The origin {origin} does not look like a Bitbucket repository address (…/scm/PROJECT/repo.git).")),
                Some(repo) => {
                    let site_host = c.bitbucket.as_deref().and_then(url_host);
                    if let Some(site_host) = site_host.filter(|h| *h != repo.host) {
                        c.origin_problem = Some(format!("The origin is on {}, but Bitbucket in Settings → DevOps is {site_host}. Point one at the other.", repo.host));
                    }
                    c.repo = Some(repo);
                }
            }
            c.origin = Some(origin);
        }
    }
    c.ok = c.jira_problem.is_none() && c.bitbucket_problem.is_none() && c.origin_problem.is_none() && c.repo.is_some();
    c
}

/// A starting point for the final steps skill: what happens once work is finished.
pub const FINAL_STEPS_TEMPLATE: &str = "---
name: agentic-final-steps
description: What happens once a piece of work is finished - deploying a change, or replying to the requester for support.
---

# Final steps

## Code work (new, enhancement, bug fix), once the pull request is open
- Who reviews, and how to ask them:
- After the merge: how the change is deployed (environments in order, commands or pipelines, who approves):
- Release notes or change records to write:
- Jira: which status, which fields to fill (fix version, resolution):

## Support questions, once the answer is ready
- How to reply to the requester (a Jira comment, its tone and what it must include):
- When to close the issue, and when to leave it open for the requester:
- When to hand over to a person instead:
";

/// A starting point for the workspace skill document; the user fills it in.
pub const SKILL_TEMPLATE: &str = "---
name: agentic-workspace
description: How work is done in this codebase - read before assessing or working on any Jira issue.
---

# How we work in this codebase

## What this codebase is
(One paragraph: what it does, who uses it, the main parts and where they live.)

## What the agent may take on
- Bug fixes in: (folders, modules)
- Small features and changes in: (folders, modules)
- Support questions about: (areas)

## What the agent must not take on
- (e.g. database schema changes, anything touching payments, changes to shared libraries)
- Anything that needs access the agent does not have, or a decision only a person can make.

## How to build and test
- Build: (command)
- Run all tests: (command)
- Run one test file: (command)
- Where tests live, and how they are named:

## How changes are made here
- Code style and conventions:
- Branches: bugfix/KEY-... and feature/KEY-... from (main/develop).
- Commit messages start with the Jira key.
- Pull requests: (reviewers, description template).

## When to ask the requester
- (e.g. the issue has no steps to reproduce, no expected behaviour, or no example data)
";

// ─── Runtime ────────────────────────────────────────────────────────────────────────────

enum Pending {
    Setup { project: String },
    Poll { project: String },
    /// An assessment asked of a master chat - the master itself or one of `Board::helpers`.
    Assess { project: String, key: String, chat: String },
    Work { project: String, key: String },
    Skills { project: String, query: String },
    /// The team's named setups in OpenSearch: listed, saved or removed by the master host.
    Shared { project: String },
    /// The board's report: descriptions and requestors for the issues listed. `run` is the window's own number for it.
    Report { project: String, run: u64 },
    /// The report's JQL, run by the master host; `rows` is what the board gave, `left_out` how many of those did not fit.
    ReportSearch { project: String, run: u64, rows: Vec<Value>, left_out: usize },
    /// A message from another issue's chat, or Fire Code's notice, handed to a chat.
    Deliver { project: String, to: String },
    /// The readiness check for Turn On, of these settings (as saved, cleaned).
    Verify { project: String, settings: String },
    Context,
}

/// A branch folder being made for approved work, off the UI thread (git fetch reaches the network).
pub struct BranchDone {
    pub project: String,
    pub item: String,
    pub branch: String,
    pub text: String,
    pub strategy_id: Option<String>,
    pub result: Result<(String, String, Option<String>), String>,
    pub reply: (String, u64, Value),
}

#[derive(Default)]
pub struct Agentic {
    boards: HashMap<String, Board>,
    pending: HashMap<String, (Pending, Instant)>,
    next: u64,
    /// Lines for chats whose host is not up yet, by chat key.
    queued: HashMap<String, Vec<Value>>,
    /// The chat a project's poll is waiting on to start, so a failed start is not retried every tick.
    started_for_poll: HashMap<String, Instant>,
    /// An assessment going on, by the chat doing it (a master chat does one at a time): the issue, and since when.
    assessing: HashMap<String, (String, Instant)>,
    /// When an assessment was refused as busy, by chat: tried again a little later.
    busy_until: HashMap<String, Instant>,
    /// What each codebase's other branch folders are changing, read with git off the window's thread at each poll.
    inflight: HashMap<String, Vec<Value>>,
    inflight_scanning: std::collections::HashSet<String>,
    /// Settings that passed the readiness check, by project: Turn On saves only these.
    verified: HashMap<String, String>,
    /// The codebase folder kept up to date with the remote (`sync_master`): the last result, and when it was asked.
    master: HashMap<String, MasterSync>,
    master_syncing: std::collections::HashSet<String>,
    master_asked: HashMap<String, Instant>,
}

/// How the codebase's own folder - the master chat's - stands against the remote's base branch, after a fetch.
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MasterSync {
    pub at: u64,
    pub base: String,
    pub branch: String,
    pub commit: String,
    pub behind: u32,
    pub ahead: u32,
    /// Commits brought in by this sync.
    pub updated: u32,
    pub fetched: bool,
    /// Why the folder was not brought up to date, or what went wrong.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

/// Fetches the remote and, when it is safe, fast-forwards the codebase's folder to it (asked for: "agent should make
/// sure master is up to date with all new changes"). Safe means: the folder is on the base branch, it has no commits
/// of its own and no uncommitted changes to tracked files, and the master chat is not in the middle of something
/// (`may_update`). Never a merge commit, a reset or a stash: anything else is said and left as it is. Branch folders
/// always start from the freshly fetched `origin/<base>`, so new work is current either way.
pub fn sync_master(repo: &Path, configured_base: Option<&str>, may_update: bool) -> MasterSync {
    let repo_text = repo.to_string_lossy().into_owned();
    let git = |args: &[&str], secs: u64| crate::git::run_git(&repo_text, args, Duration::from_secs(secs));
    let base = configured_base
        .map(|b| b.strip_prefix("origin/").unwrap_or(b).to_string())
        .or_else(|| branches::list(repo).ok().and_then(|b| b.default_branch))
        .unwrap_or_else(|| "main".into());
    let mut out = MasterSync { at: state::now_millis(), base: base.clone(), ..MasterSync::default() };
    let (fetched, fetch_out) = git(&["fetch", "--prune", "origin"], 120);
    out.fetched = fetched;
    if !fetched {
        let line = fetch_out.lines().map(str::trim).filter(|l| !l.is_empty()).last().unwrap_or("").to_string();
        out.note = Some(format!("Could not fetch from origin: {line}"));
    }
    out.branch = git(&["rev-parse", "--abbrev-ref", "HEAD"], 10).1.trim().to_string();
    let remote = format!("origin/{base}");
    let (counted, counts) = git(&["rev-list", "--left-right", "--count", &format!("HEAD...{remote}")], 20);
    if counted {
        let mut parts = counts.split_whitespace().filter_map(|n| n.parse::<u32>().ok());
        out.ahead = parts.next().unwrap_or(0);
        out.behind = parts.next().unwrap_or(0);
    } else if out.note.is_none() {
        out.note = Some(format!("{remote} was not found, so the folder cannot be compared with it."));
    }
    let head = |o: &mut MasterSync| o.commit = git(&["rev-parse", "--short", "HEAD"], 10).1.trim().to_string();
    if !counted || out.behind == 0 {
        head(&mut out);
        return out;
    }
    let why = if out.branch != base {
        Some(format!("The codebase folder is on {}, not {base}, so it was not moved. New branches still start from {remote}.", out.branch))
    } else if out.ahead > 0 {
        Some(format!("It has {} commit(s) of its own that {remote} lacks, so it cannot be fast-forwarded. Push or merge them.", out.ahead))
    } else if !git(&["status", "--porcelain", "--untracked-files=no"], 20).1.trim().is_empty() {
        Some("It has uncommitted changes, so it was not updated. Commit or stash them and it catches up at the next check.".into())
    } else if !may_update {
        Some("Brought up to date once the master chat is idle.".into())
    } else {
        None
    };
    match why {
        Some(why) => out.note = Some(out.note.map(|n| format!("{n} {why}")).unwrap_or(why)),
        None => {
            let (merged, merge_out) = git(&["merge", "--ff-only", &remote], 120);
            if merged {
                out.updated = out.behind;
                out.behind = 0;
            } else {
                let line = merge_out.lines().map(str::trim).filter(|l| !l.is_empty()).last().unwrap_or("").to_string();
                out.note = Some(format!("Fast-forward failed: {line}"));
            }
        }
    }
    head(&mut out);
    out
}

/// Work in progress in branch folders, read for the master chat: the files each changes against the base branch.
pub struct InflightDone {
    pub project: String,
    pub list: Vec<Value>,
}

/// The files a branch folder changes against `base`: committed (since they parted) and not yet committed.
pub fn changed_files(folder: &str, base: &str) -> Vec<String> {
    let mut files: Vec<String> = Vec::new();
    let (ok, out) = crate::git::run_git(folder, &["diff", "--name-only", &format!("{base}...HEAD")], Duration::from_secs(20));
    if ok {
        files.extend(out.lines().map(|l| l.trim().replace('\\', "/")).filter(|l| !l.is_empty()));
    }
    let (ok, out) = crate::git::run_git(folder, &["status", "--porcelain"], Duration::from_secs(20));
    if ok {
        for line in out.lines() {
            // "XY path" or "XY old -> new": the path as it is now.
            let Some(path) = line.get(3..) else { continue };
            let path = path.rsplit(" -> ").next().unwrap_or(path).trim().trim_matches('"').replace('\\', "/");
            if !path.is_empty() && !files.contains(&path) {
                files.push(path);
            }
        }
    }
    files.sort();
    files.dedup();
    files.truncate(200);
    files
}

/// The ref other work is compared with: the configured base branch, else the repository's default - the remote's
/// copy when there is one, since that is where pull requests land.
pub fn base_ref(repo: &Path, configured: Option<&str>) -> Option<String> {
    let name = match configured {
        Some(name) => name.to_string(),
        None => branches::list(repo).ok()?.default_branch?,
    };
    let name = name.strip_prefix("origin/").unwrap_or(&name).to_string();
    let repo_text = repo.to_string_lossy().into_owned();
    for candidate in [format!("origin/{name}"), name.clone()] {
        let (ok, _) = crate::git::run_git(&repo_text, &["rev-parse", "--verify", "--quiet", &candidate], Duration::from_secs(10));
        if ok {
            return Some(candidate);
        }
    }
    None
}

fn board_file(paths: &state::Paths, id: &str) -> PathBuf {
    paths.project_dir(id).join("agentic.json")
}

impl App {
    fn board(&mut self, id: &str) -> &mut Board {
        if !self.agentic.boards.contains_key(id) {
            let mut board = std::fs::read_to_string(board_file(&self.paths, id)).ok().and_then(|t| serde_json::from_str::<Board>(&t).ok()).unwrap_or_default();
            board.adopt_completed();
            self.agentic.boards.insert(id.to_string(), board);
        }
        self.agentic.boards.get_mut(id).expect("inserted above")
    }

    fn save_board(&mut self, id: &str) {
        let Some(board) = self.agentic.boards.get(id) else { return };
        if let Ok(text) = serde_json::to_string_pretty(board) {
            let _ = std::fs::create_dir_all(self.paths.project_dir(id));
            let _ = state::write_atomic(&board_file(&self.paths, id), &text);
        }
    }

    /// Whether this chat takes part in an agentic workspace (the master chat, or one working an issue): its host
    /// opens its session at once, since Fire Code gives it work before any page is open.
    pub fn agentic_chat(&mut self, key: &str) -> bool {
        let project = state::project_of(key).to_string();
        let board = self.board(&project);
        if board.enabled().is_none() {
            return false;
        }
        state::chat_of(key).is_none() || board.helpers.iter().any(|h| h == key) || board.items.iter().any(|i| i.chat.as_deref() == Some(key))
    }

    /// Whether this chat has the master's part: the codebase's first chat, or one of its extra master chats.
    fn master_role(&mut self, key: &str) -> bool {
        state::chat_of(key).is_none() || self.board(state::project_of(key)).helpers.iter().any(|h| h == key)
    }

    /// The master chat assessing this issue now, if one is.
    fn assessing_chat(&self, project: &str, issue: &str) -> Option<String> {
        self.agentic.assessing.iter().find(|(chat, (k, _))| state::project_of(chat) == project && k.eq_ignore_ascii_case(issue)).map(|(chat, _)| chat.clone())
    }

    /// An extra master chat's name, for a notification.
    fn helper_name(&self, key: &str) -> String {
        let chat = state::chat_of(key).unwrap_or_default();
        self.state.project(key).and_then(|p| p.chats.iter().find(|c| c.id.to_string() == chat)).map(|c| c.name.clone()).unwrap_or_else(|| "another master chat".into())
    }

    fn stop_assessing(&mut self, project: &str, issue: &str) {
        if let Some(chat) = self.assessing_chat(project, issue) {
            self.agentic.assessing.remove(&chat);
        }
    }

    /// A master chat free for the next assessment: the master itself when it is idle; when it is busy - you are talking
    /// to it, or it waits for you on another issue - an extra master chat (`Board::helpers`) that is idle. One asleep is
    /// started, and none free opens a new one ("Master 2", ...), in the background; either takes the issue once it is up.
    fn free_master(&mut self, project: &str, webview: &WebView) -> Option<String> {
        let kept: Vec<String> = self.board(project).helpers.clone();
        let existing: Vec<String> = kept.iter().filter(|h| self.state.has_chat(h)).cloned().collect();
        if existing.len() != kept.len() {
            self.board(project).helpers = existing.clone();
            self.save_board(project);
        }
        let seat = |app: &Self, key: &str| -> Seat {
            match app.runtime.get(key).map(|rt| (rt.phase, rt.process.is_some(), rt.agent == "idle")) {
                Some((Phase::Running, true, idle)) => {
                    let free = idle && !app.agentic.assessing.contains_key(key) && app.agentic.busy_until.get(key).map(|t| Instant::now() >= *t).unwrap_or(true);
                    if free { Seat::Free } else { Seat::Busy }
                }
                Some((Phase::Starting, _, _)) => Seat::Starting,
                Some((Phase::Failed, _, _)) => Seat::Failed,
                _ => Seat::Asleep,
            }
        };
        let master = seat(self, project);
        let helpers: Vec<Seat> = existing.iter().map(|h| seat(self, h)).collect();
        match choose_master(master, &helpers) {
            MasterChoice::Master => Some(project.to_string()),
            MasterChoice::Helper(at) => existing.get(at).cloned(),
            MasterChoice::Start(at) => {
                if let Some(helper) = existing.get(at).cloned() {
                    self.start(&helper, webview);
                }
                None
            }
            MasterChoice::Open => {
                self.open_helper(project, existing.len() + 2, webview);
                None
            }
            MasterChoice::Wait => None,
        }
    }

    /// A new extra master chat, in the background, with the master's part from its first start.
    fn open_helper(&mut self, project: &str, number: usize, webview: &WebView) {
        let on_disk = state::chat_numbers_on_disk(&self.paths.project_dir(project));
        let Some(p) = self.state.project_mut(project) else { return };
        let next = p.next_chat_id(&on_disk);
        p.last_chat = next;
        p.chats.push(state::Chat { id: next, name: format!("Master {number}"), folder: None, branch: None });
        let key = format!("{project}~{next}");
        self.state.save(&self.paths);
        // On the board before it starts, so it starts as a master chat (its session opens with no page).
        self.board(project).helpers.push(key.clone());
        self.save_board(project);
        self.push_projects(webview);
        self.start(&key, webview);
    }

    /// The master chat stays up while the workspace is on: it is the one reading Jira.
    pub fn agentic_keeps_awake(&mut self, key: &str) -> bool {
        state::chat_of(key).is_none() && self.board(key).enabled().is_some()
    }

    /// A codebase's settings for Fire Code's setup export: the settings, never the board.
    pub fn agentic_export(&self, id: &str) -> Option<Value> {
        let board = match self.agentic.boards.get(id) {
            Some(board) => board.clone(),
            None => std::fs::read_to_string(board_file(&self.paths, id)).ok().and_then(|t| serde_json::from_str::<Board>(&t).ok())?,
        };
        board.config.and_then(|c| serde_json::to_value(c).ok())
    }

    /// Settings from a setup file. Paused: Jira, Bitbucket and the git origin are checked on this computer when it is
    /// turned on. A skill inside the codebase's folder follows the folder to where it is now.
    pub fn agentic_import(&mut self, id: &str, value: &Value, old_root: &str, new_root: &str) {
        let Ok(mut config) = serde_json::from_value::<Config>(value.clone()) else { return };
        config.enabled = false;
        let moved = |skill: &mut SkillRef| {
            if let Some(path) = skill.path.as_mut() {
                *path = follow_folder(path, old_root, new_root);
            }
        };
        moved(&mut config.project_skill);
        if let Some(skill) = config.final_skill.as_mut() {
            moved(skill);
        }
        self.board(id).config = Some(config);
        self.save_board(id);
    }

    /// Every codebase's board, for the page.
    pub fn agentic_views(&mut self) -> Value {
        let ids: Vec<String> = self.state.projects.iter().map(|p| p.id.clone()).collect();
        let mut map = serde_json::Map::new();
        for id in ids {
            let board = self.board(&id).clone();
            if board.config.is_none() {
                continue;
            }
            let next_poll = board.enabled().map(|c| board.last_poll + c.poll_seconds as u64 * 1000);
            let assessing = self.agentic.assessing.get(&id).or_else(|| self.agentic.assessing.iter().find(|(chat, _)| state::project_of(chat) == id).map(|(_, v)| v)).map(|(k, _)| k.clone());
            // The master chat's agent stopped (a crash waits for Restart): Jira is not being read, and the board says so.
            let master_down = self.runtime.get(&id).map(|rt| rt.phase == Phase::Failed).unwrap_or(false);
            let master = self.agentic.master.get(&id).cloned();
            map.insert(id, json!({ "config": board.config, "items": board.items, "lastPoll": board.last_poll, "lastError": board.last_error, "jql": board.jql, "unassigned": board.unassigned, "nextPoll": next_poll, "assessing": assessing, "masterDown": master_down, "talks": board.talks, "master": master, "helpers": board.helpers }));
        }
        Value::Object(map)
    }

    pub fn push_agentic(&mut self, webview: &WebView) {
        let boards = self.agentic_views();
        send(webview, json!({ "type": "agentic", "boards": boards }));
    }

    /// Sends one request to a chat's host, or keeps it until that host is up.
    fn agentic_request(&mut self, key: &str, op: &str, args: Value, pending: Pending) {
        self.agentic.next += 1;
        let id = format!("w{}", self.agentic.next);
        let line = json!({ "type": "agentic", "id": id, "op": op, "args": args });
        let up = self.runtime.get(key).map(|rt| rt.phase == Phase::Running && rt.process.is_some()).unwrap_or(false);
        let sent = up && self.runtime.get(key).and_then(|rt| rt.process.as_ref()).map(|p| p.send_line(&line)).unwrap_or(false);
        if !sent {
            self.agentic.queued.entry(key.to_string()).or_default().push(line);
        }
        self.agentic.pending.insert(id, (pending, Instant::now()));
    }

    /// The chat's part, told to its host: on every start, and when the settings change.
    fn send_context(&mut self, key: &str) {
        let project = state::project_of(key).to_string();
        let board = self.board(&project).clone();
        let Some(config) = board.enabled().cloned() else {
            // Off: a master chat is told so, so its tools go.
            if self.master_role(key) {
                self.agentic_request(key, "context", json!({ "role": "master" }), Pending::Context);
            }
            return;
        };
        if self.master_role(key) {
            self.agentic_request(key, "context", json!({ "role": "master", "config": config }), Pending::Context);
        } else if let Some(item) = board.items.iter().find(|i| i.chat.as_deref() == Some(key)) {
            self.agentic_request(key, "context", json!({ "role": "item", "config": config, "item": item.wire() }), Pending::Context);
        }
    }

    /// The settings changed: every master chat of the codebase is told (the first, and the extra ones).
    fn send_master_contexts(&mut self, project: &str) {
        self.send_context(project);
        for helper in self.board(project).helpers.clone() {
            if self.state.has_chat(&helper) {
                self.send_context(&helper);
            }
        }
    }

    /// A chat's host is up: its part first, then what was waiting for it.
    pub fn agentic_host_up(&mut self, key: &str) {
        // What was waiting, kept aside so the chat's part goes first: a restarted chat has nothing queued and still
        // needs to be told it is the master chat, or which issue it works on.
        let waiting = self.agentic.queued.remove(key).unwrap_or_default();
        let is_part = self.agentic_chat(key) || (state::chat_of(key).is_none() && self.board(key).config.is_some());
        if is_part {
            self.send_context(key);
        }
        for line in waiting {
            let sent = self.runtime.get(key).and_then(|rt| rt.process.as_ref()).map(|p| p.send_line(&line)).unwrap_or(false);
            if !sent {
                self.agentic.queued.entry(key.to_string()).or_default().push(line);
            }
        }
    }

    /// A chat's host stopped. An assessment the master chat was in the middle of goes back in the queue at once, rather
    /// than holding a place until the hour-long give-up. What was queued for a host is kept: one that stopped before it
    /// came up has not had its work yet, and gets it when it next starts.
    pub fn agentic_host_exited(&mut self, key: &str) {
        if !self.master_role(key) {
            return;
        }
        let project = state::project_of(key).to_string();
        self.agentic.assessing.remove(key);
        // A report asked of the codebase's own chat will not be answered: its window is told at the next look.
        if key == project {
            let long_ago = Instant::now().checked_sub(Duration::from_secs(1000));
            for (pending, at) in self.agentic.pending.values_mut() {
                if let (Pending::Report { project: of, .. } | Pending::ReportSearch { project: of, .. }, Some(then)) = (&*pending, long_ago) {
                    if *of == project {
                        *at = then;
                    }
                }
            }
        }
        let mut changed = false;
        for item in self.board(&project).items.iter_mut() {
            if matches!(item.phase.as_str(), "assessing" | "asking") && item.chat.as_deref() == Some(key) {
                item.phase = "new".into();
                item.note = Some("The master chat stopped during the assessment - it is assessed again.".into());
                item.updated_at = state::now_millis();
                changed = true;
            }
        }
        if changed {
            self.save_board(&project);
        }
    }

    /// Every 3 seconds from `tick`: poll what is due, start the next assessment, give up on lost answers.
    pub fn agentic_tick(&mut self, webview: &WebView) {
        let now = state::now_millis();
        // Answers that will not come.
        let lost: Vec<String> = self.agentic.pending.iter().filter(|(_, (p, at))| at.elapsed() > Duration::from_secs(if matches!(p, Pending::Report { .. }) { 900 } else { 180 })).map(|(id, _)| id.clone()).collect();
        let mut changed = false;
        for id in lost {
            if let Some((pending, _)) = self.agentic.pending.remove(&id) {
                match pending {
                    Pending::Poll { project } => {
                        self.board(&project).last_error = Some("Jira did not answer in time.".into());
                        changed = true;
                    }
                    Pending::Report { project, run } | Pending::ReportSearch { project, run, .. } => send(webview, json!({ "type": "agenticReport", "id": project, "run": run, "error": "The master chat's agent stopped or did not answer in time. Run the report again." })),
                    _ => {}
                }
            }
        }
        // An assessment that has been going for an hour with nothing heard is let go of, so the queue moves.
        let stale: Vec<String> = self.agentic.assessing.iter().filter(|(_, (_, at))| at.elapsed() > Duration::from_secs(3600)).map(|(p, _)| p.clone()).collect();
        for p in stale {
            self.agentic.assessing.remove(&p);
        }

        let ids: Vec<String> = self.state.projects.iter().map(|p| p.id.clone()).collect();
        for id in ids {
            let Some(config) = self.board(&id).enabled().cloned() else { continue };
            let master_up = self.runtime.get(&id).map(|rt| rt.phase == Phase::Running && rt.process.is_some()).unwrap_or(false);
            if !master_up {
                let starting = self.runtime.get(&id).map(|rt| rt.phase == Phase::Starting).unwrap_or(false);
                let failed = self.runtime.get(&id).map(|rt| rt.phase == Phase::Failed).unwrap_or(false);
                let recently = self.agentic.started_for_poll.get(&id).map(|t| t.elapsed() < Duration::from_secs(120)).unwrap_or(false);
                if !starting && !failed && !recently {
                    self.agentic.started_for_poll.insert(id.clone(), Instant::now());
                    self.start(&id, webview);
                }
                continue;
            }
            self.keep_master_current(&id, &config);
            let polling = self.agentic.pending.values().any(|(p, _)| matches!(p, Pending::Poll { project } if *project == id));
            let last = self.board(&id).last_poll;
            if !polling && now >= last + config.poll_seconds as u64 * 1000 {
                self.board(&id).last_poll = now;
                // Issues with a branch: their pull requests are read in the same look (merged, conflicting).
                let branches = self.board(&id).tracked_branches();
                self.agentic_request(&id, "poll", json!({ "config": config, "branches": branches }), Pending::Poll { project: id.clone() });
                self.scan_inflight(&id, config.base_branch.clone());
                changed = true;
            }
            // The next assessment, when there is room: in the master chat when it is free, else in another master chat.
            let asking = self.agentic.pending.values().any(|(p, _)| matches!(p, Pending::Assess { project, .. } if *project == id));
            if !asking && self.board(&id).active() < config.max_active as usize {
                if let Some(item) = self.board(&id).next_new().cloned() {
                    if let Some(chat) = self.free_master(&id, webview) {
                        let inflight = self.inflight_for(&id, &item.key);
                        self.agentic_request(&chat, "assess", json!({ "config": config, "item": item.wire(), "inflight": inflight }), Pending::Assess { project: id.clone(), key: item.key.clone(), chat: chat.clone() });
                    }
                }
            }
        }
        if changed {
            self.push_agentic(webview);
        }
    }

    /// Fetches and, when safe, fast-forwards the codebase's folder - on the poll's rhythm, at most every two minutes,
    /// off the window's thread. Moving files under the master chat while it works would change what it is reading,
    /// so that happens only while it is idle and assessing nothing.
    fn keep_master_current(&mut self, id: &str, config: &Config) {
        if self.agentic.master_syncing.contains(id) {
            return;
        }
        let every = Duration::from_secs((config.poll_seconds as u64).max(120));
        if self.agentic.master_asked.get(id).map(|t| t.elapsed() < every).unwrap_or(false) {
            return;
        }
        let Some(repo) = self.state.project(id).map(|p| PathBuf::from(&p.path)) else { return };
        // A hub codebase's folder is a copy of the hub, not a git checkout: nothing to fetch.
        if config.hub {
            return;
        }
        let idle = self.runtime.get(id).map(|rt| rt.agent == "idle").unwrap_or(false);
        let may_update = idle && !self.agentic.assessing.contains_key(id);
        self.agentic.master_asked.insert(id.to_string(), Instant::now());
        self.agentic.master_syncing.insert(id.to_string());
        let (proxy, project, base) = (self.proxy.clone(), id.to_string(), config.base_branch.clone());
        std::thread::spawn(move || {
            let sync = sync_master(&repo, base.as_deref(), may_update);
            let _ = proxy.send_event(UserEvent::AgenticMaster(Box::new((project, sync))));
        });
    }

    pub fn agentic_master_done(&mut self, project: String, sync: MasterSync, webview: &WebView) {
        self.agentic.master_syncing.remove(&project);
        // A fast-forward that had to wait for an idle chat is tried again at the next tick, not in two minutes.
        if sync.behind > 0 && sync.note.as_deref().is_some_and(|n| n.contains("once the master chat is idle")) {
            self.agentic.master_asked.remove(&project);
        }
        let changed = self.agentic.master.get(&project).map(|m| (m.behind, m.ahead, &m.commit, &m.note) != (sync.behind, sync.ahead, &sync.commit, &sync.note)).unwrap_or(true);
        self.agentic.master.insert(project, sync);
        if changed {
            self.push_agentic(webview);
        }
    }

    /// Reads what each in-progress branch folder changes, off the window's thread (git is quick, a dead share is not).
    fn scan_inflight(&mut self, project: &str, configured_base: Option<String>) {
        if self.agentic.inflight_scanning.contains(project) {
            return;
        }
        let targets: Vec<(String, String, String, String)> = self
            .board(project)
            .items
            .iter()
            .filter(|i| matches!(i.phase.as_str(), "working" | "review" | "blocked" | "needsInfo"))
            .filter_map(|i| Some((i.key.clone(), i.summary.clone(), i.branch.clone()?, i.chat.clone()?)))
            .collect::<Vec<_>>()
            .into_iter()
            .filter_map(|(key, summary, branch, chat)| Some((key, summary, branch, self.state.chat_folder(&chat)?)))
            .collect();
        let Some(repo) = self.state.project(project).map(|p| PathBuf::from(&p.path)) else { return };
        if targets.is_empty() {
            self.agentic.inflight.insert(project.to_string(), Vec::new());
            return;
        }
        self.agentic.inflight_scanning.insert(project.to_string());
        let proxy = self.proxy.clone();
        let project = project.to_string();
        std::thread::spawn(move || {
            let base = base_ref(&repo, configured_base.as_deref());
            let list = targets
                .into_iter()
                .filter(|(_, _, _, folder)| Path::new(folder).is_dir())
                .map(|(key, summary, branch, folder)| {
                    let files = base.as_deref().map(|b| changed_files(&folder, b)).unwrap_or_default();
                    json!({ "key": key, "summary": summary, "branch": branch, "files": files })
                })
                .collect();
            let _ = proxy.send_event(UserEvent::AgenticInflight(Box::new(InflightDone { project, list })));
        });
    }

    /// What git found each branch changing. Two branches changing the same file that their chats have not settled:
    /// the chat that started later is told (once per file), so it talks to the other before it goes further.
    pub fn agentic_inflight_done(&mut self, done: InflightDone, webview: &WebView) {
        let project = done.project.clone();
        self.agentic.inflight_scanning.remove(&project);
        self.agentic.inflight.insert(done.project, done.list.clone());
        let now = state::now_millis();
        let unsettled = self.board(&project).unsettled(&done.list, now);
        if unsettled.is_empty() {
            return;
        }
        self.save_board(&project);
        for (later, earlier, files) in unsettled {
            let Some(talk) = self.board(&project).talk(&later, &earlier).cloned() else { continue };
            self.deliver(&project, &later, &earlier, "notice", "", &files, &talk, webview);
        }
        self.push_agentic(webview);
    }

    /// Work in progress on the other branches, for an assessment: what git shows each changing, with what its chat
    /// said it will change.
    fn inflight_for(&mut self, project: &str, exclude: &str) -> Vec<Value> {
        let scanned = self.agentic.inflight.get(project).cloned().unwrap_or_default();
        let board = self.board(project);
        board
            .items
            .iter()
            .filter(|i| is_changing(&i.phase) && i.branch.is_some() && !i.key.eq_ignore_ascii_case(exclude))
            .map(|i| {
                let files: Vec<String> = board.files_of(&i.key, &scanned).into_iter().map(|(f, _)| f).collect();
                json!({ "key": i.key, "summary": i.summary, "branch": i.branch, "files": files })
            })
            .collect()
    }

    /// Hands a message to an issue's chat - starting the chat if it is not running. Its host shows it and gives it to
    /// the agent at its next step, or starts a turn with it when the chat is idle.
    #[allow(clippy::too_many_arguments)]
    fn deliver(&mut self, project: &str, to: &str, from: &str, kind: &str, text: &str, files: &[String], talk: &Talk, webview: &WebView) {
        let board = self.board(project).clone();
        let Some(config) = board.enabled().cloned() else { return };
        let Some(target) = board.item(to) else { return };
        let Some(chat) = target.chat.clone() else { return };
        if !self.state.has_chat(&chat) {
            return;
        }
        let from_item = board.item(from);
        let theirs: Vec<Value> = from_item.map(|i| i.intents.iter().filter(|it| files.iter().any(|f| same_file(f, &it.file))).map(|it| json!({ "file": it.file, "change": it.change })).collect()).unwrap_or_default();
        let args = json!({
            "config": config,
            "item": target.wire(),
            "from": from,
            "fromSummary": from_item.map(|i| i.summary.clone()).unwrap_or_default(),
            "fromBranch": from_item.and_then(|i| i.branch.clone()),
            "kind": kind,
            "text": text,
            "files": files,
            "theirIntents": theirs,
            "talk": { "status": talk.status, "terms": talk.terms, "proposedBy": talk.proposed_by, "rounds": talk.rounds, "maxRounds": MAX_ROUNDS, "files": talk.files },
        });
        let running = self.runtime.get(&chat).map(|rt| matches!(rt.phase, Phase::Running | Phase::Starting)).unwrap_or(false);
        self.agentic_request(&chat, "message", args, Pending::Deliver { project: project.to_string(), to: to.to_string() });
        if !running {
            self.start(&chat, webview);
        }
    }

    /// The user is needed: two chats could not agree.
    fn tell_stuck(&mut self, project: &str, talk: &Talk) {
        if !self.state.settings.notifications {
            return;
        }
        let name = self.state.project(project).map(|p| p.name.clone()).unwrap_or_default();
        let proxy = self.proxy.clone();
        let pid = project.to_string();
        system::notify(
            &name,
            &format!("{} and {} could not agree how to change {} - decide on the agentic board.", talk.a, talk.b, talk.files.iter().take(3).cloned().collect::<Vec<_>>().join(", ")),
            Some("Agentic workspace - needs you"),
            &self.icon_file,
            &[],
            move |action| {
                let _ = proxy.send_event(UserEvent::Toast { id: pid.clone(), action });
            },
        );
    }

    /// An agentic line from a chat's host; false when it is not one.
    pub fn agentic_line(&mut self, from: &str, generation: u64, payload: &Value, webview: &WebView) -> bool {
        match payload.get("type").and_then(Value::as_str) {
            Some("agenticAnswer") => {
                let id = payload.get("id").and_then(Value::as_str).unwrap_or("").to_string();
                let result = if payload.get("ok") == Some(&Value::Bool(true)) {
                    Ok(payload.get("data").cloned().unwrap_or(Value::Null))
                } else {
                    Err(payload.get("error").and_then(Value::as_str).unwrap_or("It failed.").to_string())
                };
                self.agentic_answered(&id, result, webview);
                true
            }
            Some("agenticAsk") => {
                self.agentic_asked(from, generation, payload, webview);
                true
            }
            _ => false,
        }
    }

    /// The report's rows to its window, then - from the master chat's host - each one's description and requestor.
    fn send_report(&mut self, project: &str, run: u64, rows: Vec<Value>, left_out: usize, search_error: Option<String>, webview: &WebView) {
        let items: Vec<Value> = rows.iter().map(|r| json!({ "key": r["key"], "summary": r["summary"] })).collect();
        send(webview, json!({ "type": "agenticReport", "id": project, "run": run, "rows": rows, "leftOut": left_out, "searchError": search_error }));
        if items.is_empty() {
            return;
        }
        let master_up = self.runtime.get(project).map(|rt| rt.process.is_some()).unwrap_or(false);
        if !master_up {
            self.start(project, webview);
        }
        self.agentic_request(project, "doneReport", json!({ "items": items }), Pending::Report { project: project.to_string(), run });
    }

    fn agentic_answered(&mut self, id: &str, result: Result<Value, String>, webview: &WebView) {
        let Some((pending, _)) = self.agentic.pending.remove(id) else { return };
        match pending {
            Pending::Context => {}
            Pending::Shared { project } => {
                let message = match result {
                    Ok(data) => json!({ "type": "agenticShared", "id": project, "data": data }),
                    Err(error) => json!({ "type": "agenticShared", "id": project, "error": error }),
                };
                send(webview, message);
            }
            Pending::Report { project, run } => {
                let message = match result {
                    Ok(data) => json!({ "type": "agenticReport", "id": project, "run": run, "data": data }),
                    Err(error) => json!({ "type": "agenticReport", "id": project, "run": run, "error": error }),
                };
                send(webview, message);
            }
            // The JQL's issues join the board's. A refused JQL is said, and the board's own rows still get descriptions.
            Pending::ReportSearch { project, run, rows, left_out } => {
                let (rows, left_out, error) = match result {
                    Ok(data) => {
                        let (rows, more) = add_found(rows, &data);
                        (rows, left_out + more, None)
                    }
                    Err(error) => (rows, left_out, Some(error)),
                };
                self.send_report(&project, run, rows, left_out, error, webview);
            }
            Pending::Skills { project, query } => {
                let message = match result {
                    Ok(data) => json!({ "type": "agenticSkills", "id": project, "query": query, "data": data }),
                    Err(error) => json!({ "type": "agenticSkills", "id": project, "query": query, "error": error }),
                };
                send(webview, message);
            }
            Pending::Setup { project } => {
                let message = match result {
                    Ok(data) => json!({ "type": "agenticSetup", "id": project, "data": data }),
                    Err(error) => json!({ "type": "agenticSetup", "id": project, "error": error }),
                };
                send(webview, message);
            }
            Pending::Poll { project } => {
                let now = state::now_millis();
                let mut added = Vec::new();
                let mut news = PrNews::default();
                {
                    let board = self.board(&project);
                    match result {
                        Ok(data) => {
                            board.last_error = data.get("prError").and_then(Value::as_str).map(|e| format!("Jira was read, but Bitbucket's pull requests were not: {e}"));
                            board.jql = data.get("jql").and_then(Value::as_str).map(str::to_string);
                            board.unassigned = data.get("unassigned").filter(|v| v.is_object()).cloned();
                            let issues = data.get("issues").and_then(Value::as_array).cloned().unwrap_or_default();
                            added = board.merge(&issues, now);
                            let prs = data.get("prs").and_then(Value::as_array).cloned().unwrap_or_default();
                            news = board.take_prs(&prs, now);
                            board.prune_talks(now);
                        }
                        Err(error) => board.last_error = Some(error),
                    }
                }
                self.save_board(&project);
                if self.state.settings.notifications && (!news.merged.is_empty() || !news.conflicted.is_empty() || !news.released.is_empty()) {
                    let name = self.state.project(&project).map(|p| p.name.clone()).unwrap_or_default();
                    let mut lines: Vec<String> = Vec::new();
                    if !news.merged.is_empty() {
                        lines.push(format!("Merged: {}.", news.merged.join(", ")));
                    }
                    if !news.conflicted.is_empty() {
                        lines.push(format!("Now conflicting with the base branch: {} - ask its chat to resolve it from the board.", news.conflicted.join(", ")));
                    }
                    if !news.released.is_empty() {
                        lines.push(format!("Queued again now that what they waited for is merged: {}.", news.released.join(", ")));
                    }
                    let proxy = self.proxy.clone();
                    let pid = project.clone();
                    system::notify(&name, &lines.join(" "), Some("Agentic workspace"), &self.icon_file, &[], move |action| {
                        let _ = proxy.send_event(UserEvent::Toast { id: pid.clone(), action });
                    });
                }
                if !added.is_empty() && self.state.settings.notifications {
                    let name = self.state.project(&project).map(|p| p.name.clone()).unwrap_or_default();
                    let body = if added.len() == 1 { format!("New in Jira: {} - the master chat is assessing it.", added[0]) } else { format!("{} new Jira issues: {}. The master chat assesses them one at a time.", added.len(), added.join(", ")) };
                    let proxy = self.proxy.clone();
                    let pid = project.clone();
                    system::notify(&name, &body, Some("Agentic workspace"), &self.icon_file, &[], move |action| {
                        let _ = proxy.send_event(UserEvent::Toast { id: pid.clone(), action });
                    });
                }
                self.push_agentic(webview);
            }
            Pending::Assess { project, key, chat } => {
                match result {
                    Ok(data) if data.get("started") == Some(&Value::Bool(true)) => {
                        self.agentic.assessing.insert(chat.clone(), (key.clone(), Instant::now()));
                        let elsewhere = chat != project;
                        if let Some(item) = self.board(&project).item_mut(&key) {
                            item.phase = "assessing".into();
                            item.note = if elsewhere { Some("Assessed in another master chat - the master chat was busy.".into()) } else { None };
                            item.updated_at = state::now_millis();
                            item.chat = Some(chat.clone());
                        }
                    }
                    Ok(_) => {
                        // That chat was busy (you were talking to it): the next look uses another, or tries again.
                        self.agentic.busy_until.insert(chat.clone(), Instant::now() + Duration::from_secs(20));
                    }
                    Err(error) => {
                        if let Some(item) = self.board(&project).item_mut(&key) {
                            item.phase = "undecided".into();
                            item.note = Some(format!("Could not start the assessment: {error}"));
                        }
                    }
                }
                self.save_board(&project);
                self.push_agentic(webview);
            }
            Pending::Verify { project, settings } => {
                let message = match result {
                    Ok(data) => {
                        if data.get("ok") == Some(&Value::Bool(true)) {
                            self.agentic.verified.insert(project.clone(), settings);
                        } else {
                            self.agentic.verified.remove(&project);
                        }
                        json!({ "type": "agenticVerify", "id": project, "data": data })
                    }
                    Err(error) => json!({ "type": "agenticVerify", "id": project, "error": error }),
                };
                send(webview, message);
            }
            Pending::Deliver { project, to } => {
                if let Err(error) = result {
                    if let Some(item) = self.board(&project).item_mut(&to) {
                        item.note = Some(format!("A message from another issue's chat could not be given to this chat: {error}"));
                    }
                    self.save_board(&project);
                    self.push_agentic(webview);
                }
            }
            Pending::Work { project, key } => {
                if let Err(error) = result {
                    if let Some(item) = self.board(&project).item_mut(&key) {
                        item.note = Some(format!("The branch chat did not start the work: {error}. Open it and ask it to carry on."));
                    }
                    self.save_board(&project);
                    self.push_agentic(webview);
                }
            }
        }
    }

    fn agentic_reply(&self, to: &str, generation: u64, id: &Value, result: Result<Value, String>) {
        let Some(rt) = self.runtime.get(to) else { return };
        if rt.generation != generation {
            return;
        }
        if let Some(process) = &rt.process {
            let line = match result {
                Ok(data) => json!({ "type": "agenticReply", "id": id, "ok": true, "data": data }),
                Err(error) => json!({ "type": "agenticReply", "id": id, "ok": false, "error": error }),
            };
            process.send_line(&line);
        }
    }

    fn agentic_asked(&mut self, from: &str, generation: u64, payload: &Value, webview: &WebView) {
        let id = payload.get("id").cloned().unwrap_or(Value::Null);
        let op = payload.get("op").and_then(Value::as_str).unwrap_or("");
        let args = payload.get("args").cloned().unwrap_or_else(|| json!({}));
        let project = state::project_of(from).to_string();
        if self.board(&project).enabled().is_none() {
            return self.agentic_reply(from, generation, &id, Err("The agentic workspace is switched off for this codebase.".into()));
        }
        let now = state::now_millis();
        match op {
            "settled" => {
                let key = args.get("key").and_then(Value::as_str).unwrap_or("").to_uppercase();
                let master = self.master_role(from);
                if self.agentic.assessing.get(from).map(|(k, _)| k.eq_ignore_ascii_case(&key)).unwrap_or(false) && master {
                    self.agentic.assessing.remove(from);
                }
                if let Some(item) = self.board(&project).item_mut(&key) {
                    if (item.phase == "assessing" || item.phase == "asking") && master && item.chat.as_deref().is_none_or(|c| c == from) {
                        item.phase = "undecided".into();
                        item.note = Some("The assessment ended without a decision - see its master chat, or assess it again.".into());
                        item.updated_at = now;
                    }
                }
                self.save_board(&project);
                self.push_agentic(webview);
                self.agentic_reply(from, generation, &id, Ok(json!({})));
            }
            "report" => {
                let key = args.get("key").and_then(Value::as_str).unwrap_or("").to_uppercase();
                let outcome = args.get("outcome").and_then(Value::as_str).unwrap_or("").to_string();
                // "later" comes from the start-work form (Not now, or waiting for a new strategy), never from the model.
                if !matches!(outcome.as_str(), "cannot" | "needsInfo" | "declined" | "blocked" | "review" | "done" | "later" | "waiting" | "taken") {
                    return self.agentic_reply(from, generation, &id, Err(format!("\"{outcome}\" is not an outcome.")));
                }
                let summary: String = args.get("summary").and_then(Value::as_str).unwrap_or("").chars().take(1500).collect();
                let link = args.get("link").and_then(Value::as_str).filter(|l| l.starts_with("https://") || l.starts_with("http://")).map(str::to_string);
                let waits_for = args.get("waitsFor").and_then(Value::as_str).map(str::to_uppercase).filter(|k| !k.is_empty() && !k.eq_ignore_ascii_case(&key));
                if outcome == "waiting" && waits_for.is_none() {
                    return self.agentic_reply(from, generation, &id, Err("Waiting needs the issue it waits for.".into()));
                }
                let found = {
                    let board = self.board(&project);
                    let mut finished = false;
                    let mut newly_done = false;
                    let found = match board.item_mut(&key) {
                        Some(item) => {
                            newly_done = outcome == "done" && item.phase != "done";
                            item.phase = outcome.clone();
                            item.left_queue = if outcome == "taken" { Some(false) } else { None };
                            item.note = Some(summary);
                            if link.is_some() {
                                item.link = link;
                            }
                            item.waits_for = if outcome == "waiting" { waits_for } else { None };
                            item.updated_at = now;
                            finished = outcome == "done";
                            true
                        }
                        None => false,
                    };
                    if newly_done {
                        board.note_completed(&key, now);
                    }
                    if finished {
                        board.release_waiting(std::slice::from_ref(&key), now);
                    }
                    found
                };
                if !found {
                    return self.agentic_reply(from, generation, &id, Err(format!("{key} is not on this workspace's board.")));
                }
                self.stop_assessing(&project, &key);
                self.save_board(&project);
                self.push_agentic(webview);
                self.agentic_reply(from, generation, &id, Ok(json!({})));
            }
            "start" => self.agentic_start(from, generation, id, &args, webview),
            // An issue's chat says which files it will change; the answer is who else changes them.
            "claim" => {
                let Some(key) = self.board(&project).item_of_chat(from).map(|i| i.key.clone()).filter(|_| state::chat_of(from).is_some()) else {
                    return self.agentic_reply(from, generation, &id, Err("Only a chat working on an issue on its own branch claims files.".into()));
                };
                let intents: Vec<Intent> = serde_json::from_value(args.get("files").cloned().unwrap_or(Value::Null)).unwrap_or_default();
                if intents.is_empty() {
                    return self.agentic_reply(from, generation, &id, Err("Name the files, each with the change in one line.".into()));
                }
                let inflight = self.agentic.inflight.get(&project).cloned().unwrap_or_default();
                let result = self.board(&project).claim(&key, intents, &inflight, now);
                self.save_board(&project);
                self.push_agentic(webview);
                self.agentic_reply(from, generation, &id, result.map(|overlaps| json!({ "key": key, "overlaps": overlaps })));
            }
            // A message to another issue's chat: plain, a proposal, or accepting its proposal.
            "say" => {
                let Some(key) = self.board(&project).item_of_chat(from).map(|i| i.key.clone()).filter(|_| state::chat_of(from).is_some()) else {
                    return self.agentic_reply(from, generation, &id, Err("Only a chat working on an issue on its own branch talks to the others.".into()));
                };
                let to = args.get("to").and_then(Value::as_str).unwrap_or("").to_uppercase();
                let kind = args.get("kind").and_then(Value::as_str).unwrap_or("message").to_string();
                let text = args.get("text").and_then(Value::as_str).unwrap_or("").to_string();
                let files: Vec<String> = args.get("files").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str).map(str::to_string).collect();
                let said = self.board(&project).say(&key, &to, &kind, &text, &files, now);
                let said = match said {
                    Ok(said) => said,
                    Err(error) => return self.agentic_reply(from, generation, &id, Err(error)),
                };
                self.save_board(&project);
                if said.stuck_now {
                    // Both are told to leave those files alone; the user decides on the board.
                    let files = said.talk.files.clone();
                    self.deliver(&project, &to, &key, "stuck", &text, &files, &said.talk, webview);
                    self.tell_stuck(&project, &said.talk);
                    self.push_agentic(webview);
                    return self.agentic_reply(
                        from,
                        generation,
                        &id,
                        Ok(json!({ "stuck": true, "talk": said.talk, "note": format!("That was one exchange too many: the user decides now. Do not change {} until they do; carry on with everything else.", said.talk.files.join(", ")) })),
                    );
                }
                self.deliver(&project, &to, &key, &kind, &text, &files, &said.talk, webview);
                self.push_agentic(webview);
                self.agentic_reply(from, generation, &id, Ok(json!({ "delivered": true, "talk": said.talk })));
            }
            // The start-work form is on screen in the master chat: the board says so, and so does Windows when the
            // master chat is not the one you are looking at - the form waits for you, and nothing else moves.
            "asking" => {
                let key = args.get("key").and_then(Value::as_str).unwrap_or("").to_uppercase();
                let summary = {
                    let board = self.board(&project);
                    match board.item_mut(&key) {
                        Some(item) => {
                            item.phase = "asking".into();
                            item.note = Some(if state::chat_of(from).is_none() { "Assessed - waiting for you to start it, in the master chat.".into() } else { "Assessed - waiting for you to start it, in another master chat (the master chat was busy).".into() });
                            item.chat = Some(from.to_string());
                            item.updated_at = now;
                            Some(item.summary.clone())
                        }
                        None => None,
                    }
                };
                self.save_board(&project);
                self.push_agentic(webview);
                let away = self.active.as_deref() != Some(from) || !self.focused;
                if let (true, true, Some(summary)) = (away, self.state.settings.notifications, summary) {
                    let name = self.state.project(&project).map(|p| p.name.clone()).unwrap_or_default();
                    let proxy = self.proxy.clone();
                    // The chat holding the form: clicking the notification opens that one.
                    let pid = from.to_string();
                    let place = if state::chat_of(from).is_none() { "the master chat".to_string() } else { format!("{} (the master chat was busy)", self.helper_name(from)) };
                    system::notify(&name, &format!("{key} is ready to start: {summary}"), Some(&format!("Agentic workspace - choose in {place}")), &self.icon_file, &[], move |action| {
                        let _ = proxy.send_event(UserEvent::Toast { id: pid.clone(), action });
                    });
                }
                self.agentic_reply(from, generation, &id, Ok(json!({})));
            }
            _ => self.agentic_reply(from, generation, &id, Err(format!("\"{op}\" is not something Fire Code does."))),
        }
    }

    /// Work the user approved in the master chat. Support stays there; code work gets a branch folder and a chat.
    fn agentic_start(&mut self, from: &str, generation: u64, id: Value, args: &Value, webview: &WebView) {
        let project = state::project_of(from).to_string();
        let item_value = args.get("item").cloned().unwrap_or(Value::Null);
        let key = item_value.get("key").and_then(Value::as_str).unwrap_or("").to_uppercase();
        if key.is_empty() {
            return self.agentic_reply(from, generation, &id, Err("No issue was named.".into()));
        }
        let kind = args.get("kind").and_then(Value::as_str).filter(|k| WORK_KINDS.contains(k)).unwrap_or("new").to_string();
        let strategy_id = args.get("strategyId").and_then(Value::as_str).map(str::to_string);
        let strategy_name = args.get("strategyName").and_then(Value::as_str).map(str::to_string);
        let now = state::now_millis();
        {
            let board = self.board(&project);
            if board.item_mut(&key).is_none() {
                // Proposed on the user's request, before Fire Code's poll found it: it joins the board here.
                board.merge(std::slice::from_ref(&item_value), now);
            }
            if let Some(item) = board.item_mut(&key) {
                item.kind = kind.clone();
                item.strategy = strategy_name.clone();
                item.phase = "working".into();
                item.updated_at = now;
                item.note = None;
                if kind == "support" {
                    item.chat = Some(from.to_string());
                    item.note = Some(if state::chat_of(from).is_none() { "Being answered in the master chat.".into() } else { "Being answered in another master chat.".into() });
                }
            }
        }
        self.stop_assessing(&project, &key);
        self.save_board(&project);
        self.push_agentic(webview);
        if kind == "support" {
            return self.agentic_reply(from, generation, &id, Ok(json!({ "chat": "this chat" })));
        }
        let branch = args.get("branch").and_then(Value::as_str).unwrap_or("").to_string();
        let base = args.get("base").and_then(Value::as_str).unwrap_or("main").to_string();
        let text = args.get("text").and_then(Value::as_str).unwrap_or("").to_string();
        // A hub codebase: the issue's chat works on the codebase itself (its edits reach the hub as they land), no branch.
        let on_hub = self.board(&project).enabled().map(|c| c.hub).unwrap_or(false);
        if on_hub {
            if text.is_empty() {
                return self.agentic_reply(from, generation, &id, Err("No work was sent.".into()));
            }
            let done = BranchDone { project, item: key, branch: String::new(), text, strategy_id, result: Ok((String::new(), String::new(), None)), reply: (from.to_string(), generation, id) };
            return self.agentic_branch_done(done, webview);
        }
        if branch.is_empty() || text.is_empty() {
            return self.agentic_reply(from, generation, &id, Err("No branch or work was sent.".into()));
        }
        let Some(p) = self.state.project(&project).cloned() else { return };
        let repo = PathBuf::from(&p.path);
        let chosen = branches::chosen_root(Path::new(&self.state.config_file(&p.id)));
        let folder = branches::folder_for(&repo, &branch, chosen.as_deref());
        let proxy = self.proxy.clone();
        let reply = (from.to_string(), generation, id);
        let item_key = key.clone();
        // git fetch reaches Bitbucket and may take a while: never on the window's thread.
        std::thread::spawn(move || {
            let result = make_branch_folder(&repo, &branch, &base, &folder);
            let _ = proxy.send_event(UserEvent::AgenticBranch(Box::new(BranchDone { project, item: item_key, branch, text, strategy_id, result, reply })));
        });
    }

    /// The branch folder is ready (or not): the chat opens on it and is given the work.
    pub fn agentic_branch_done(&mut self, done: BranchDone, webview: &WebView) {
        let BranchDone { project, item, branch, text, strategy_id, result, reply } = done;
        let (from, generation, id) = reply;
        let (folder, local, note) = match result {
            Ok(made) => made,
            Err(error) => {
                if let Some(entry) = self.board(&project).item_mut(&item) {
                    entry.phase = "blocked".into();
                    entry.note = Some(format!("The branch {branch} exists in Bitbucket, but its folder here could not be made: {error}"));
                }
                self.save_board(&project);
                self.push_agentic(webview);
                return self.agentic_reply(&from, generation, &id, Err(format!("The branch {branch} was created in Bitbucket, but its folder here could not be made: {error}")));
            }
        };
        let summary = self.board(&project).item_mut(&item).map(|i| i.summary.clone()).unwrap_or_default();
        let mut title = format!("{item} · {summary}");
        if title.chars().count() > 60 {
            title = title.chars().take(59).collect::<String>() + "…";
        }
        let on_disk = state::chat_numbers_on_disk(&self.paths.project_dir(&project));
        let Some(p) = self.state.project_mut(&project) else { return };
        let next = p.next_chat_id(&on_disk);
        p.last_chat = next;
        // On a hub codebase (no folder made): the chat works on the codebase itself, beside the others.
        let on_hub = folder.is_empty();
        p.chats.push(state::Chat { id: next, name: title.clone(), folder: (!on_hub).then_some(folder), branch: (!on_hub).then(|| local.clone()) });
        let key = format!("{project}~{next}");
        self.state.save(&self.paths);
        let config = self.board(&project).enabled().cloned();
        let wire = {
            let board = self.board(&project);
            match board.item_mut(&item) {
                Some(entry) => {
                    entry.chat = Some(key.clone());
                    entry.branch = (!on_hub).then(|| local.clone());
                    entry.note = note.clone();
                    entry.wire()
                }
                None => Value::Null,
            }
        };
        self.save_board(&project);
        // Its part and its work, sent when its host is up (it starts now, without taking the screen).
        let mut work = json!({ "config": config, "item": wire, "text": text });
        if let Some(strategy) = strategy_id {
            work["strategyId"] = json!(strategy);
        }
        self.agentic_request(&key, "work", work, Pending::Work { project: project.clone(), key: item.clone() });
        self.push_projects(webview);
        self.start(&key, webview);
        self.push_agentic(webview);
        let place = if on_hub { "on the hub codebase".to_string() } else { format!("on branch {local}") };
        send(webview, json!({ "type": "notice", "level": "info", "text": format!("{item}: work started in the new tab \"{title}\" {place}.") }));
        let mut data = json!({ "chat": title });
        if let Some(note) = note {
            data["note"] = json!(note);
        }
        self.agentic_reply(&from, generation, &id, Ok(data));
    }

    /// Requests from the page.
    pub fn agentic_command(&mut self, id: &str, op: &str, args: &Value, webview: &WebView) {
        let Some(project) = self.state.project(id).cloned() else { return };
        let pid = project.id.clone();
        match op {
            "check" => {
                let checks = check(&self.state.config_file(&project.id), &project.path, project.hub.is_some());
                let board = self.board(&pid).clone();
                let suggested_skill = Path::new(&project.path).join(".lightcode").join("skills").join("agentic-workspace.md");
                send(
                    webview,
                    json!({ "type": "agenticCheck", "id": pid, "checks": checks, "config": board.config.unwrap_or_default(), "skillTemplatePath": suggested_skill.to_string_lossy() }),
                );
                // The repository's branches for the base branch list - git here, off the window's thread. A hub codebase has none.
                if !checks.hub {
                    let proxy = self.proxy.clone();
                    let repo = PathBuf::from(&project.path);
                    let id = pid.clone();
                    std::thread::spawn(move || {
                        let message = match branches::list(&repo) {
                            Ok(found) => {
                                let mut names: Vec<String> = found.local.clone();
                                for remote in &found.remote {
                                    let name = remote.strip_prefix("origin/").unwrap_or(remote).to_string();
                                    if name != "HEAD" && !names.contains(&name) {
                                        names.push(name);
                                    }
                                }
                                names.sort();
                                json!({ "type": "agenticBranches", "id": id, "branches": names, "defaultBranch": found.default_branch })
                            }
                            Err(error) => json!({ "type": "agenticBranches", "id": id, "branches": [], "error": error }),
                        };
                        let _ = proxy.send_event(UserEvent::Page(message));
                    });
                }
                if checks.ok {
                    // What only Jira and Bitbucket can say: the token works, which projects and statuses exist.
                    let repo = checks.repo.clone();
                    let jira_project = args.get("jiraProject").and_then(Value::as_str).map(str::to_string).or_else(|| self.board(&pid).config.as_ref().map(|c| c.jira_project.clone()).filter(|k| !k.is_empty()));
                    let master_up = self.runtime.get(&pid).map(|rt| rt.process.is_some()).unwrap_or(false);
                    if !master_up {
                        self.start(&pid, webview);
                    }
                    self.agentic_request(&pid, "setup", json!({ "repo": repo, "jiraProject": jira_project, "hub": checks.hub }), Pending::Setup { project: pid.clone() });
                }
            }
            // Skills to choose from: this codebase's and, by meaning, the team pool's (the master chat's host searches).
            "skills" => {
                let query: String = args.get("query").and_then(Value::as_str).unwrap_or("").chars().take(300).collect();
                let master_up = self.runtime.get(&pid).map(|rt| rt.process.is_some()).unwrap_or(false);
                if !master_up {
                    self.start(&pid, webview);
                }
                self.agentic_request(&pid, "skills", json!({ "query": query }), Pending::Skills { project: pid.clone(), query });
            }
            // The team's named setups (asked for: shareable through OpenSearch, chosen in this window).
            "shared" => {
                let action = match args.get("action").and_then(Value::as_str) {
                    Some("save") => "save",
                    Some("remove") => "remove",
                    _ => "list",
                };
                let name: String = args.get("name").and_then(Value::as_str).unwrap_or("").chars().take(80).collect();
                let master_up = self.runtime.get(&pid).map(|rt| rt.process.is_some()).unwrap_or(false);
                if !master_up {
                    self.start(&pid, webview);
                }
                let config = args.get("config").cloned().unwrap_or(Value::Null);
                self.agentic_request(&pid, "shared", json!({ "action": action, "name": name, "config": config }), Pending::Shared { project: pid.clone() });
            }
            // Finished issues in a date range: the rows at once from the board, then - from the master chat's host -
            // each one's description in the agent's words and who asked for it.
            "report" => {
                let millis = |k: &str| args.get(k).and_then(Value::as_u64).unwrap_or(0);
                let (from, until, run) = (millis("from"), millis("until"), millis("run"));
                // `board` is absent from a window that knows no JQL: the board's issues, as before.
                let from_board = args.get("board").and_then(Value::as_bool).unwrap_or(true);
                let jql: String = args.get("jql").and_then(Value::as_str).unwrap_or("").trim().chars().take(4000).collect();
                let mut rows = if from_board { self.board(&pid).completed_between(from, until) } else { Vec::new() };
                let left_out = rows.len().saturating_sub(REPORT_MAX);
                rows.truncate(REPORT_MAX);
                if jql.is_empty() {
                    return self.send_report(&pid, run, rows, left_out, None, webview);
                }
                let master_up = self.runtime.get(&pid).map(|rt| rt.process.is_some()).unwrap_or(false);
                if !master_up {
                    self.start(&pid, webview);
                }
                self.agentic_request(&pid, "reportSearch", json!({ "jql": jql, "limit": REPORT_MAX }), Pending::ReportSearch { project: pid.clone(), run, rows, left_out });
            }
            "lookup" => {
                let checks = check(&self.state.config_file(&project.id), &project.path, project.hub.is_some());
                self.agentic_request(&pid, "setup", json!({ "repo": checks.repo, "jiraProject": args.get("jiraProject"), "hub": checks.hub }), Pending::Setup { project: pid.clone() });
            }
            // A starting point in this codebase's skills folder, chosen at once; the user fills it in. Never replaces one.
            "createSkill" => {
                let which = if args.get("which").and_then(Value::as_str) == Some("final") { "final" } else { "project" };
                let (file_name, name, template) = if which == "final" {
                    ("agentic-final-steps.md", "agentic-final-steps", FINAL_STEPS_TEMPLATE)
                } else {
                    ("agentic-workspace.md", "agentic-workspace", SKILL_TEMPLATE)
                };
                let file = Path::new(&project.path).join(".lightcode").join("skills").join(file_name);
                let result = if file.exists() {
                    Ok(())
                } else {
                    file.parent().map(std::fs::create_dir_all).transpose().map_err(|e| e.to_string()).and_then(|_| state::write_atomic(&file, template))
                };
                match result {
                    Ok(()) => send(webview, json!({ "type": "agenticSkill", "id": pid, "which": which, "name": name, "path": file.to_string_lossy() })),
                    Err(error) => send(webview, json!({ "type": "notice", "level": "error", "text": format!("Could not write {}: {error}", file.display()) })),
                }
            }
            // Everything needed before Turn On, checked by the master chat's host against these settings.
            "verify" => {
                let checks = check(&self.state.config_file(&project.id), &project.path, project.hub.is_some());
                if !checks.ok {
                    let why = [checks.jira_problem, checks.bitbucket_problem, checks.origin_problem].into_iter().flatten().collect::<Vec<_>>().join(" ");
                    return send(webview, json!({ "type": "agenticVerify", "id": pid, "error": why }));
                }
                let config: Config = match serde_json::from_value(args.get("config").cloned().unwrap_or(Value::Null)).map_err(|e| e.to_string()).and_then(|c: Config| c.cleaned()) {
                    Ok(c) => c,
                    Err(error) => return send(webview, json!({ "type": "agenticVerify", "id": pid, "error": error })),
                };
                let mut config = config;
                config.repo = checks.repo.clone().unwrap_or_default();
                config.hub = checks.hub;
                config.enabled = true;
                let settings = serde_json::to_string(&config).unwrap_or_default();
                let master_up = self.runtime.get(&pid).map(|rt| rt.process.is_some()).unwrap_or(false);
                if !master_up {
                    self.start(&pid, webview);
                }
                self.agentic_request(&pid, "verify", json!({ "config": config }), Pending::Verify { project: pid.clone(), settings });
            }
            "save" => {
                let checks = check(&self.state.config_file(&project.id), &project.path, project.hub.is_some());
                if !checks.ok {
                    let why = [checks.jira_problem, checks.bitbucket_problem, checks.origin_problem].into_iter().flatten().collect::<Vec<_>>().join(" ");
                    return send(webview, json!({ "type": "agenticSaved", "id": pid, "ok": false, "error": why }));
                }
                let config: Config = match serde_json::from_value(args.get("config").cloned().unwrap_or(Value::Null)) {
                    Ok(c) => c,
                    Err(error) => return send(webview, json!({ "type": "agenticSaved", "id": pid, "ok": false, "error": format!("The settings could not be read: {error}") })),
                };
                let mut config = match config.cleaned() {
                    Ok(c) => c,
                    Err(error) => return send(webview, json!({ "type": "agenticSaved", "id": pid, "ok": false, "error": error })),
                };
                config.repo = checks.repo.unwrap_or_default();
                config.hub = checks.hub;
                config.enabled = true;
                // Only settings the master chat's host checked and passed: every sign-in, status, skill and the model.
                if self.agentic.verified.get(&pid) != Some(&serde_json::to_string(&config).unwrap_or_default()) {
                    return send(webview, json!({ "type": "agenticSaved", "id": pid, "ok": false, "error": "These settings have not passed the readiness check yet - wait for it to finish, and fix what it names." }));
                }
                {
                    let board = self.board(&pid);
                    let project_changed = board.config.as_ref().map(|c| c.jira_project != config.jira_project).unwrap_or(false);
                    if project_changed {
                        board.items.retain(|i| !matches!(i.phase.as_str(), "new" | "undecided"));
                    }
                    board.config = Some(config);
                    board.last_poll = 0;
                    board.last_error = None;
                }
                self.save_board(&pid);
                self.send_master_contexts(&pid);
                send(webview, json!({ "type": "agenticSaved", "id": pid, "ok": true }));
                self.push_agentic(webview);
            }
            "disable" => {
                if let Some(c) = self.board(&pid).config.as_mut() {
                    c.enabled = false;
                }
                self.agentic.assessing.retain(|chat, _| state::project_of(chat) != pid);
                self.save_board(&pid);
                self.send_master_contexts(&pid);
                self.push_agentic(webview);
            }
            "enable" => {
                if let Some(c) = self.board(&pid).config.as_mut() {
                    c.enabled = true;
                }
                self.board(&pid).last_poll = 0;
                self.save_board(&pid);
                self.send_master_contexts(&pid);
                self.push_agentic(webview);
            }
            // The user settles two chats' disagreement (or settles it before they do): both are told.
            "talk" => {
                let a = args.get("a").and_then(Value::as_str).unwrap_or("").to_uppercase();
                let b = args.get("b").and_then(Value::as_str).unwrap_or("").to_uppercase();
                let terms = match args.get("first").and_then(Value::as_str).map(str::to_uppercase) {
                    Some(first) if first == a || first == b => {
                        let second = if first == a { b.clone() } else { a.clone() };
                        format!(
                            "{first} goes first: it changes these files as it planned and its pull request is merged first. {second} keeps its changes to them small, and once {first} is merged it merges the base branch in and builds on {first}'s version."
                        )
                    }
                    _ => args.get("terms").and_then(Value::as_str).unwrap_or("").to_string(),
                };
                let now = state::now_millis();
                let talk = match self.board(&pid).decide(&a, &b, &terms, now) {
                    Ok(talk) => talk,
                    Err(error) => return send(webview, json!({ "type": "notice", "level": "error", "text": error })),
                };
                self.save_board(&pid);
                let files = talk.files.clone();
                self.deliver(&pid, &a, &b, "decided", &terms, &files, &talk, webview);
                self.deliver(&pid, &b, &a, "decided", &terms, &files, &talk, webview);
                self.push_agentic(webview);
            }
            "pollNow" => {
                self.board(&pid).last_poll = 0;
                self.agentic.busy_until.remove(&pid);
                self.push_agentic(webview);
            }
            "item" => {
                let key = args.get("key").and_then(Value::as_str).unwrap_or("").to_string();
                let action = args.get("action").and_then(Value::as_str).unwrap_or("");
                let now = state::now_millis();
                let mut select: Option<String> = None;
                // Its pull request conflicts with the base branch: its chat merges the base in and resolves it.
                if action == "resolve" {
                    let board = self.board(&pid).clone();
                    let Some(item) = board.item(&key).cloned() else { return };
                    let (Some(config), Some(chat), Some(pr)) = (board.enabled().cloned(), item.chat.clone(), item.pr.clone()) else {
                        return send(webview, json!({ "type": "notice", "level": "error", "text": format!("{key} has no chat or pull request to resolve.") }));
                    };
                    let base = if pr.to.is_empty() { config.base_branch.clone().unwrap_or_else(|| "main".into()) } else { pr.to.clone() };
                    let running = self.runtime.get(&chat).map(|rt| matches!(rt.phase, Phase::Running | Phase::Starting)).unwrap_or(false);
                    self.agentic_request(&chat, "resolve", json!({ "config": config, "item": item.wire(), "base": base, "pr": { "id": pr.id, "url": pr.url } }), Pending::Work { project: pid.clone(), key: key.clone() });
                    if !running {
                        self.start(&chat, webview);
                    }
                    if let Some(entry) = self.board(&pid).item_mut(&key) {
                        entry.phase = "working".into();
                        entry.note = Some(format!("Asked to merge {base} in and resolve the conflict."));
                        entry.updated_at = now;
                    }
                    self.save_board(&pid);
                    self.push_agentic(webview);
                    return;
                }
                {
                    let assessing_this = self.assessing_chat(&pid, &key).is_some();
                    let board = self.board(&pid);
                    match action {
                        // Assess it (again) next: to the front of the queue.
                        "assess" => {
                            if let Some(at) = board.items.iter().position(|i| i.key.eq_ignore_ascii_case(&key)) {
                                let mut item = board.items.remove(at);
                                item.phase = "new".into();
                                item.note = Some("Queued by you.".into());
                                item.updated_at = now;
                                board.items.insert(0, item);
                            }
                        }
                        "skip" => {
                            if let Some(item) = board.item_mut(&key) {
                                if !assessing_this {
                                    item.phase = "declined".into();
                                    item.note = Some("Skipped by you - it will not be assessed unless you queue it again.".into());
                                    item.updated_at = now;
                                }
                            }
                        }
                        "done" => {
                            let newly_done = board.item(&key).is_some_and(|i| i.phase != "done");
                            if let Some(item) = board.item_mut(&key) {
                                item.phase = "done".into();
                                item.note = Some("Marked done by you.".into());
                                item.updated_at = now;
                            }
                            if newly_done {
                                board.note_completed(&key, now);
                            }
                            board.release_waiting(std::slice::from_ref(&key), now);
                        }
                        // Waiting for another issue to be merged: assessed now instead.
                        "release" => {
                            if let Some(item) = board.item_mut(&key) {
                                if item.phase == "waiting" {
                                    item.phase = "new".into();
                                    item.waits_for = None;
                                    item.note = Some("Started now by you, without waiting.".into());
                                    item.updated_at = now;
                                }
                            }
                        }
                        "forget" => board.items.retain(|i| !i.key.eq_ignore_ascii_case(&key) || assessing_this),
                        "open" => select = board.items.iter().find(|i| i.key.eq_ignore_ascii_case(&key)).and_then(|i| i.chat.clone()),
                        _ => {}
                    }
                }
                self.save_board(&pid);
                if let Some(chat) = select.filter(|c| self.state.has_chat(c)) {
                    self.select(&chat, webview);
                    send(webview, json!({ "type": "select", "id": chat }));
                }
                self.push_agentic(webview);
            }
            _ => {}
        }
    }
}

/// Fetches the branch the master chat made in Bitbucket and opens a folder on it. If the fetch fails (no git
/// credentials, say), the branch is made here from the base, under the same name - pushing it later joins the two.
fn make_branch_folder(repo: &Path, branch: &str, base: &str, folder: &Path) -> Result<(String, String, Option<String>), String> {
    let repo_text = repo.to_string_lossy().into_owned();
    let refspec = format!("+refs/heads/{branch}:refs/remotes/origin/{branch}");
    let (fetched, fetch_out) = crate::git::run_git(&repo_text, &["fetch", "origin", &refspec], Duration::from_secs(120));
    let open = |r: Result<(PathBuf, String), String>| r.map(|(made, local)| (made.to_string_lossy().into_owned(), local));
    let made = if fetched {
        open(branches::add(repo, &format!("origin/{branch}"), None, folder)).map(|(f, l)| (f, l, None))
    } else {
        let (base_fetched, _) = crate::git::run_git(&repo_text, &["fetch", "origin", base], Duration::from_secs(120));
        let start = if base_fetched { format!("origin/{base}") } else { base.to_string() };
        let first_line = fetch_out.lines().find(|l| !l.trim().is_empty()).unwrap_or("").trim().to_string();
        open(branches::add(repo, branch, Some(&start), folder)).map(|(f, l)| {
            (f, l, Some(format!("git could not fetch the new branch ({first_line}), so it was made here from {start} under the same name; pushing it joins the two")))
        })
    }?;
    let _ = branches::mark_for_setup(Path::new(&made.0));
    Ok(made)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Asked for: "when a new jira comes in, if first chat is busy, it should automatically use next chat to get user attention".
    #[test]
    fn a_new_issue_goes_to_the_next_master_chat_when_the_first_is_busy() {
        use Seat::*;
        // The master chat free: it assesses, as before.
        assert_eq!(choose_master(Free, &[Free]), MasterChoice::Master);
        // Busy - you are talking to it, or its start form waits for you: an extra master chat that is free.
        assert_eq!(choose_master(Busy, &[Busy, Free]), MasterChoice::Helper(1));
        // None yet, or all busy: a new one is opened (in the background), up to the limit.
        assert_eq!(choose_master(Busy, &[]), MasterChoice::Open);
        assert_eq!(choose_master(Busy, &[Busy, Busy]), MasterChoice::Open);
        assert_eq!(choose_master(Busy, &[Busy; MAX_HELPERS]), MasterChoice::Wait);
        // One kept from before and asleep is started rather than opening another; one on its way up is waited for.
        assert_eq!(choose_master(Busy, &[Busy, Asleep]), MasterChoice::Start(1));
        assert_eq!(choose_master(Busy, &[Starting, Asleep]), MasterChoice::Wait);
        // One that crashed is left for Restart, never used, and does not stop another being opened.
        assert_eq!(choose_master(Busy, &[Failed]), MasterChoice::Open);
        // The master chat not up is not busy: the poll starts it, and the issue waits for it.
        assert_eq!(choose_master(Asleep, &[Free]), MasterChoice::Wait);
        assert_eq!(choose_master(Starting, &[]), MasterChoice::Wait);
    }

    /// Asked for: a JupyterHub codebase has no Bitbucket (changes are made on the hub), and may still be a workspace.
    #[test]
    fn a_hub_codebase_needs_jira_only() {
        let dir = std::env::temp_dir().join(format!("fc-hubcheck-{}", state::now_millis()));
        std::fs::create_dir_all(&dir).unwrap();
        let config = dir.join("config.json");
        std::fs::write(&config, r#"{"jira":{"baseUrl":"https://jira.example","tokenRef":"jira:token"}}"#).unwrap();
        let folder = dir.to_string_lossy().into_owned();
        let hub = check(&config.to_string_lossy(), &folder, true);
        assert!(hub.ok && hub.hub, "{hub:?}");
        assert!(hub.bitbucket_problem.is_none() && hub.origin_problem.is_none());
        // Elsewhere Bitbucket and a git origin are still required.
        let local = check(&config.to_string_lossy(), &folder, false);
        assert!(!local.ok && local.bitbucket_problem.is_some());
        // And without Jira, not even a hub codebase.
        std::fs::write(&config, "{}").unwrap();
        assert!(!check(&config.to_string_lossy(), &folder, true).ok);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A real remote and a clone: behind is fast-forwarded; local edits, own commits or a busy chat leave it alone.
    #[test]
    fn the_master_folder_is_kept_up_to_date_only_when_it_is_safe() {
        let root = std::env::temp_dir().join(format!("fc-master-{}", state::now_millis()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let git = |dir: &Path, args: &[&str]| {
            let ok = std::process::Command::new("git").args(["-c", "user.email=t@t", "-c", "user.name=t"]).args(args).current_dir(dir).output().unwrap().status.success();
            assert!(ok, "git {args:?}");
        };
        let upstream = root.join("upstream");
        std::fs::create_dir_all(&upstream).unwrap();
        git(&upstream, &["init", "-q", "-b", "main"]);
        std::fs::write(upstream.join("a.txt"), "1").unwrap();
        git(&upstream, &["add", "-A"]);
        git(&upstream, &["commit", "-qm", "one"]);
        git(&root, &["clone", "-q", "upstream", "master"]);
        let master = root.join("master");
        let commit_upstream = |n: &str| {
            std::fs::write(upstream.join("a.txt"), n).unwrap();
            git(&upstream, &["commit", "-qam", n]);
        };

        commit_upstream("2");
        let busy = sync_master(&master, None, false);
        assert_eq!((busy.behind, busy.updated), (1, 0));
        assert!(busy.note.unwrap().contains("idle"));
        let done = sync_master(&master, None, true);
        assert_eq!((done.behind, done.updated, done.note), (0, 1, None));
        assert_eq!(std::fs::read_to_string(master.join("a.txt")).unwrap(), "2");

        commit_upstream("3");
        std::fs::write(master.join("a.txt"), "mine").unwrap();
        let dirty = sync_master(&master, None, true);
        assert_eq!((dirty.behind, dirty.updated), (1, 0));
        assert!(dirty.note.unwrap().contains("uncommitted"));
        assert_eq!(std::fs::read_to_string(master.join("a.txt")).unwrap(), "mine", "never touched");

        git(&master, &["commit", "-qam", "local"]);
        let own = sync_master(&master, None, true);
        assert_eq!(own.ahead, 1);
        assert!(own.note.unwrap().contains("of its own"));

        git(&master, &["checkout", "-q", "-b", "side"]);
        let side = sync_master(&master, Some("main"), true);
        assert!(side.note.unwrap().contains("not main"));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_skill_in_the_codebase_follows_it_to_another_computer() {
        assert_eq!(follow_folder(r"D:\work\pay\.lightcode\skills\a.md", r"d:\work\pay", r"C:\src\pay"), r"C:\src\pay\.lightcode\skills\a.md");
        // A folder that merely starts the same is not the codebase.
        assert_eq!(follow_folder(r"D:\work\payments\a.md", r"D:\work\pay", r"C:\x"), r"D:\work\payments\a.md");
        assert_eq!(follow_folder(r"C:\Users\me\skills\a.md", r"D:\work\pay", r"C:\x"), r"C:\Users\me\skills\a.md");
        assert_eq!(follow_folder("D:/work/pay/a.md", "D:/work/pay/", "C:/x/"), "C:/x/a.md");
    }

    #[test]
    fn origins_in_every_shape_bitbucket_gives() {
        let https = parse_origin("https://jdoe@git.example.com/scm/proj/payments.git").unwrap();
        assert_eq!(https, Repo { project: "PROJ".into(), repo: "payments".into(), host: "git.example.com".into() });
        let ssh = parse_origin("ssh://git@git.example.com:7999/proj/payments.git").unwrap();
        assert_eq!(ssh.project, "PROJ");
        assert_eq!(ssh.repo, "payments");
        assert_eq!(ssh.host, "git.example.com");
        let scp = parse_origin("git@git.example.com:proj/payments.git").unwrap();
        assert_eq!(scp.repo, "payments");
        let personal = parse_origin("https://git.example.com/scm/~jdoe/tools.git").unwrap();
        assert_eq!(personal.project, "~jdoe");
        assert!(parse_origin("C:\\repos\\x").is_none());
        assert!(parse_origin("https://git.example.com/").is_none());
    }

    #[test]
    fn settings_are_cleaned_and_refused_with_a_reason() {
        let skill = std::env::temp_dir().join(format!("agentic-skill-{}.md", std::process::id()));
        std::fs::write(&skill, "x").unwrap();
        let config = Config {
            jira_project: " proj ".into(),
            statuses: vec!["Ready for Work, Triaged".into(), " ".into()],
            poll_seconds: 5,
            max_active: 50,
            project_skill: SkillRef { name: " agentic-workspace ".into(), path: Some(skill.to_string_lossy().into_owned()), owner: None },
            final_skill: Some(SkillRef { name: "  ".into(), path: None, owner: None }),
            strategies: [("bug".to_string(), "s1".to_string()), ("support".to_string(), "__none".to_string()), ("chores".to_string(), "s2".to_string())].into_iter().collect(),
            status_done: Some("  ".into()),
            ..Config::default()
        };
        let c = config.clone().cleaned().unwrap();
        assert_eq!(c.jira_project, "PROJ");
        assert_eq!(c.statuses, vec!["Ready for Work".to_string(), "Triaged".to_string()]);
        assert_eq!((c.poll_seconds, c.max_active), (30, 20));
        assert_eq!(c.status_done, None);
        assert!(c.ask_first);
        assert_eq!(c.project_skill.name, "agentic-workspace");
        // A blank final steps skill is none; only the four kinds keep a strategy, and "none" is no entry.
        assert_eq!(c.final_skill, None);
        assert_eq!(c.strategies.into_iter().collect::<Vec<_>>(), vec![("bug".to_string(), "s1".to_string())]);
        // A team skill has no file here, and that is fine.
        let team = Config { project_skill: SkillRef { name: "how-we-work".into(), path: None, owner: Some("a colleague".into()) }, ..config.clone() };
        assert!(team.cleaned().is_ok());
        let gone = Config { project_skill: SkillRef { name: "x".into(), path: Some("C:\\nowhere\\x.md".into()), owner: None }, ..config.clone() };
        assert!(gone.cleaned().unwrap_err().contains("no longer exists"));
        assert!(Config { project_skill: SkillRef::default(), ..config.clone() }.cleaned().is_err());
        assert!(Config { jira_project: "".into(), ..config }.cleaned().is_err());
        let _ = std::fs::remove_file(skill);
    }

    fn issue(key: &str, status: &str) -> Value {
        json!({ "key": key, "summary": "s", "type": "Bug", "status": status, "kind": "bug", "url": "u" })
    }

    #[test]
    fn the_board_adds_new_keeps_work_and_requeues_what_came_back() {
        let mut board = Board::default();
        assert_eq!(board.merge(&[issue("P-1", "Ready"), issue("P-2", "Ready")], 1), vec!["P-1".to_string(), "P-2".to_string()]);
        board.item_mut("P-1").unwrap().phase = "working".into();
        board.item_mut("P-2").unwrap().phase = "needsInfo".into();
        // P-1 left the ready status (we moved it); P-2 came back from the requester.
        let added = board.merge(&[issue("P-2", "Ready"), issue("P-3", "Ready")], 2);
        assert_eq!(added, vec!["P-2".to_string(), "P-3".to_string()]);
        assert_eq!(board.item_mut("P-1").unwrap().phase, "working");
        assert_eq!(board.item_mut("P-2").unwrap().phase, "new");
        // A new one that stopped being ready before it was assessed leaves the board.
        board.merge(&[issue("P-2", "Ready")], 3);
        assert!(board.item_mut("P-3").is_none());
        assert_eq!(board.active(), 1);
        assert_eq!(board.next_new().map(|i| i.key.clone()), Some("P-2".to_string()));
        // Declined stays declined while it is still in the ready status.
        board.item_mut("P-2").unwrap().phase = "declined".into();
        assert!(board.merge(&[issue("P-2", "Ready")], 4).is_empty());
    }

    #[test]
    fn an_issue_somebody_took_and_gave_back_is_queued_again() {
        let mut board = Board::default();
        board.merge(&[issue("P-1", "Ready")], 1);
        board.item_mut("P-1").unwrap().phase = "taken".into();
        board.item_mut("P-1").unwrap().left_queue = Some(false);
        // Still listed: Jira's search is behind. Assessing it again would only find it taken again.
        assert!(board.merge(&[issue("P-1", "Ready")], 2).is_empty());
        // Gone from the queue, then unassigned again.
        assert!(board.merge(&[], 3).is_empty());
        assert_eq!(board.merge(&[issue("P-1", "Ready")], 4), vec!["P-1".to_string()]);
        assert_eq!(board.item_mut("P-1").unwrap().phase, "new");
        // One a board from before this was kept calls taken, and Jira lists now, comes back too.
        board.item_mut("P-1").unwrap().phase = "taken".into();
        assert_eq!(board.merge(&[issue("P-1", "Ready")], 5), vec!["P-1".to_string()]);
    }

    fn working(board: &mut Board, key: &str, chat: &str) {
        board.merge(&[issue(key, "Ready")], 1);
        let item = board.item_mut(key).unwrap();
        item.phase = "working".into();
        item.chat = Some(chat.into());
        item.branch = Some(format!("feature/{key}"));
    }

    fn intent(file: &str, change: &str) -> Intent {
        Intent { file: file.into(), change: change.into() }
    }

    #[test]
    fn a_claim_names_who_else_changes_the_files_from_their_claim_and_from_git() {
        let mut board = Board::default();
        working(&mut board, "P-1", "c~2");
        working(&mut board, "P-2", "c~3");
        working(&mut board, "P-3", "c~4");
        board.claim("P-1", vec![intent("src/api.ts", "add a retry option to fetchAll")], &[], 1).unwrap();
        // P-3 has not claimed, but git shows it changing src\util.ts.
        let inflight = vec![json!({ "key": "P-3", "files": ["src/util.ts"] })];
        let found = board.claim("P-2", vec![intent("./src/API.ts", "rename fetchAll"), intent("src\\util.ts", "x"), intent("README.md", "y")], &inflight, 2).unwrap();
        assert_eq!(found.len(), 2);
        assert_eq!(found[0]["key"], "P-1");
        assert_eq!(found[0]["files"][0]["theirChange"], "add a retry option to fetchAll");
        assert_eq!(found[1]["key"], "P-3");
        assert_eq!(found[1]["files"][0]["file"], "src/util.ts");
        assert!(found[1]["files"][0]["theirChange"].is_null());
        // The pair's talk exists now, holding the files in common.
        assert_eq!(board.talk("P-1", "P-2").unwrap().files, vec!["src/api.ts".to_string()]);
        // A finished issue is nobody to clash with.
        board.item_mut("P-1").unwrap().phase = "done".into();
        assert_eq!(board.claim("P-2", vec![intent("src/api.ts", "rename")], &[], 3).unwrap().len(), 0);
        assert!(board.claim("P-1", vec![intent("a", "b")], &[], 3).is_err());
    }

    #[test]
    fn two_chats_propose_and_accept_and_too_many_rounds_go_to_the_user() {
        let mut board = Board::default();
        working(&mut board, "P-1", "c~2");
        working(&mut board, "P-2", "c~3");
        assert!(board.say("P-1", "P-2", "accept", "", &[], 1).is_err(), "nothing to accept yet");
        let said = board.say("P-1", "P-2", "propose", "P-1 adds the helper first; P-2 calls it.", &["src/api.ts".into()], 2).unwrap();
        assert_eq!(said.talk.status, "proposed");
        assert!(board.say("P-1", "P-2", "accept", "", &[], 3).is_err(), "nobody accepts their own proposal");
        let said = board.say("P-2", "P-1", "accept", "Fine.", &[], 4).unwrap();
        assert_eq!(said.talk.status, "agreed");
        assert_eq!(said.talk.decided_by.as_deref(), Some("P-2"));
        assert_eq!(said.talk.terms.as_deref(), Some("P-1 adds the helper first; P-2 calls it."));
        // Counter-proposals past the limit: the user decides, and nobody may talk on until they do.
        let mut last = None;
        for round in 0..=MAX_ROUNDS {
            let from = if round % 2 == 0 { "P-1" } else { "P-2" };
            let to = if from == "P-1" { "P-2" } else { "P-1" };
            last = Some(board.say(from, to, "propose", &format!("terms {round}"), &[], 5 + round as u64).unwrap());
        }
        assert!(last.unwrap().stuck_now);
        assert!(board.say("P-1", "P-2", "message", "hello", &[], 20).is_err());
        let talk = board.decide("P-2", "P-1", "P-2 goes first.", 21).unwrap();
        assert_eq!(talk.status, "agreed");
        assert_eq!(talk.decided_by.as_deref(), Some("you"));
        // Nobody to talk to once the other issue is not being worked on.
        board.item_mut("P-2").unwrap().phase = "done".into();
        assert!(board.say("P-1", "P-2", "message", "still there?", &[], 22).is_err());
    }

    #[test]
    fn git_overlaps_nobody_settled_are_told_once_to_the_later_chat() {
        let mut board = Board::default();
        working(&mut board, "P-1", "c~2");
        working(&mut board, "P-2", "c~10");
        let inflight = vec![json!({ "key": "P-1", "files": ["src/a.ts", "src/b.ts"] }), json!({ "key": "P-2", "files": ["src/b.ts"] })];
        let found = board.unsettled(&inflight, 1);
        assert_eq!(found, vec![("P-2".to_string(), "P-1".to_string(), vec!["src/b.ts".to_string()])]);
        assert!(board.unsettled(&inflight, 2).is_empty(), "said once");
        // A new file in common is said; one the pair already talks about is not.
        let inflight = vec![json!({ "key": "P-1", "files": ["src/b.ts", "src/c.ts"] }), json!({ "key": "P-2", "files": ["src/b.ts", "src/c.ts"] })];
        assert_eq!(board.unsettled(&inflight, 3)[0].2, vec!["src/c.ts".to_string()]);
    }

    #[test]
    fn the_reports_jql_adds_issues_once_and_says_how_many_did_not_fit() {
        let found = |n: usize, total: usize| json!({ "total": total, "issues": (0..n).map(|i| json!({ "key": format!("Q-{i}"), "status": "Open" })).collect::<Vec<_>>() });
        let board = vec![json!({ "key": "Q-1", "completedAt": 50 })];
        let (rows, left) = add_found(board.clone(), &json!({ "total": 5, "issues": [{ "key": "X-1", "completedAt": 90, "status": "Closed" }, { "key": "X-2", "status": "Open" }, { "key": "Q-1", "completedAt": 70, "status": "Done" }] }));
        assert_eq!(rows.iter().map(|r| r["key"].as_str().unwrap()).collect::<Vec<_>>(), vec!["X-1", "Q-1", "X-2"]);
        assert_eq!((rows[1]["completedAt"].as_u64(), rows[1]["status"].as_str(), left), (Some(50), Some("Done"), 2));
        // Alone, Jira's order stays.
        let (rows, left) = add_found(Vec::new(), &found(3, 3));
        assert_eq!((rows[0]["key"].as_str(), rows.len(), left), (Some("Q-0"), 3, 0));
        let full: Vec<Value> = (0..REPORT_MAX).map(|i| json!({ "key": format!("B-{i}"), "completedAt": 1000 - i })).collect();
        let (rows, left) = add_found(full, &found(2, 10));
        assert_eq!((rows.len(), left), (REPORT_MAX, 10));
    }

    #[test]
    fn the_report_keeps_what_was_completed_whatever_happens_to_its_card() {
        let mut board = Board::default();
        for key in ["P-1", "P-2", "P-3"] {
            working(&mut board, key, "c~2");
        }
        // P-1 by its merge, said again at the next look; P-2 on a board from before completions were kept.
        let merged = json!({ "key": "P-1", "id": 7, "url": "u", "state": "MERGED", "conflicted": false, "to": "main" });
        board.take_prs(&[merged.clone()], 100);
        board.take_prs(&[merged], 150);
        let old = board.item_mut("P-2").unwrap();
        old.phase = "done".into();
        old.updated_at = 200;
        board.adopt_completed();
        board.adopt_completed();
        assert_eq!(board.completed.len(), 2);
        let keys = |rows: &[Value]| rows.iter().map(|r| r["key"].as_str().unwrap().to_string()).collect::<Vec<_>>();
        assert_eq!(keys(&board.completed_between(0, 1000)), vec!["P-2", "P-1"], "newest first; the one still being worked is not there");
        assert_eq!(keys(&board.completed_between(0, 200)), vec!["P-1"], "the end is not included");
        // Its card removed: still reported. Back in Jira's queue: reported, and marked as open again.
        board.items.retain(|i| i.key != "P-1");
        board.merge(&[issue("P-2", "Ready")], 300);
        let rows = board.completed_between(0, 1000);
        assert_eq!(keys(&rows), vec!["P-2", "P-1"]);
        assert_eq!((&rows[0]["reopened"], &rows[1]["reopened"]), (&json!(true), &json!(false)));
        // Finished a second time: one row, at the later time.
        board.item_mut("P-2").unwrap().phase = "done".into();
        board.note_completed("P-2", 400);
        let rows = board.completed_between(0, 1000);
        assert_eq!((rows.len(), &rows[0]["completedAt"]), (2, &json!(400)));
        // Kept in the board's file.
        let again: Board = serde_json::from_str(&serde_json::to_string(&board).unwrap()).unwrap();
        assert_eq!(again.completed, board.completed);
    }

    #[test]
    fn a_merge_finishes_the_issue_and_queues_what_waited_for_it() {
        let mut board = Board::default();
        working(&mut board, "P-1", "c~2");
        board.merge(&[issue("P-2", "Ready")], 1);
        let waiting = board.item_mut("P-2").unwrap();
        waiting.phase = "waiting".into();
        waiting.waits_for = Some("P-1".into());
        let pr = |state: &str, conflicted: bool| json!({ "key": "P-1", "id": 7, "url": "u", "state": state, "conflicted": conflicted, "to": "main" });
        let news = board.take_prs(&[pr("OPEN", true)], 2);
        assert_eq!(news.conflicted, vec!["P-1".to_string()]);
        assert!(board.take_prs(&[pr("OPEN", true)], 3).conflicted.is_empty(), "a conflict is said once");
        let news = board.take_prs(&[pr("MERGED", false)], 4);
        assert_eq!(news.merged, vec!["P-1".to_string()]);
        assert_eq!(news.released, vec!["P-2".to_string()]);
        assert_eq!(board.item_mut("P-2").unwrap().phase, "new");
        assert_eq!(board.item_mut("P-1").unwrap().phase, "done");
    }
}
