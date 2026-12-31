//! Alert feeds: alerts another process records in an OpenSearch index, shown by Fire Code (asked for: "user will
//! configure an opensearch index, which should have the alert info as html, and severity of the alert, so Fire Code
//! should poll that index and whenever new alert comes it should display them in beautiful way"; then a source field to
//! group and filter by, groups of monitors and feeds - shareable with the team - snoozing, dismissing, an agent to
//! explain, and a skill created with the agent where none explains an alert).
//!
//! What lives here is the model and its storage, with no window and no network, so all of it is tested: feeds and
//! groups (`alert-feeds.json`), each feed's alerts and what the user did with them (`alerts/<feed>.json`), and each
//! alert's HTML in a file of its own (`alerts/html/<feed>/<key>.html`), served to a sandboxed frame by `main.rs`
//! (`/alert-html`) under a policy that runs no script and fetches nothing. The polling, the windows and the team's
//! copy of shared groups are `alerts_app.rs`; the reading of the index is the executor host (`monitoring/alertFeed.ts`).

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use crate::monitor::{Level, Mode};

/// Alerts kept per feed, newest kept; and how many days back they are kept at most. Sized for a busy feed (asked for:
/// "even when there 10000 alerts in one day"): five days of that. What is kept in memory per alert is small - the
/// message's text only as a search excerpt (`TEXT_KEPT`); the whole message stays in its own file.
pub const KEEP_ALERTS: usize = 50_000;
pub const KEEP_DAYS: i64 = 90;
/// Characters of an alert's text kept with it for search and the list; the agent reads the whole message from its file.
pub const TEXT_KEPT: usize = 800;

/// Where alert HTML is read from by the `/alert-html` handler, which runs without the app. Set once at start.
pub static ROOT: OnceLock<PathBuf> = OnceLock::new();

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Feed {
    /// The feed's id: letters, digits and dashes, unique.
    pub name: String,
    pub title: String,
    /// An OpenSearch connection in the settings monitoring runs with.
    pub store_id: String,
    /// The index (wildcards allowed: `alerts-*`).
    pub index: String,
    pub time_field: String,
    pub html_field: String,
    pub severity_field: String,
    pub title_field: String,
    pub source_field: String,
    pub skill_field: String,
    /// A field holding what makes alerts the same alert (rule name, check id, fingerprint). Blank: source and normalised
    /// title decide (`normalise_title`, the same rule as core's `alertIdentity.ts`).
    pub key_field: String,
    /// Keep a meanings cache of this feed's alerts (embeddings, one per distinct alert) to find alike ones worded
    /// differently. Off by default; sends alert titles to the embedding endpoint. Each person's own.
    pub meanings: bool,
    /// The search connection (in the settings monitoring runs with) holding the meanings cache.
    pub meanings_store: String,
    /// OpenSearch query string narrowing the documents.
    pub query: String,
    /// Seconds between polls.
    pub every_secs: u64,
    /// The skill that explains this feed's alerts, when no source has its own.
    pub skill: Option<String>,
    /// A skill per source: checked before `skill`.
    pub source_skills: BTreeMap<String, String>,
    /// Severity words (lower case) to a colour, beside the built-in ones.
    pub severity_map: BTreeMap<String, Level>,
    /// An alert nobody handled stops colouring the tile after this many hours (0: until handled).
    pub open_hours: u32,
    /// The least severe level that notifies.
    pub notify_from: Level,
    /// Replaces the level's mode from Settings → Monitoring for this feed.
    pub mode: Option<Mode>,
    /// How far back the first poll reads: alerts already there are shown, never notified one by one.
    pub first_hours: u32,
    /// A dismissal, acknowledgement or snooze by anyone on the team applies here too (asked for: "if an alert is
    /// dismissed by one user, will it be dismissed for other users too?" - a setting, off by default). Shared with the
    /// feed: it is the team's decision.
    pub shared_actions: bool,
    /// With `shared_actions`, monitoring agents' decisions apply to everyone as well. Off by default, so one person's
    /// agent never silences an alert for the team unless they all chose that.
    pub shared_agent_actions: bool,
    pub enabled: bool,
    /// What the message field holds: `html`, `text` (shown as text, line breaks kept) or `auto` (decided per alert).
    pub message_format: String,
    /// Published to the team (by selection: the user ticks which feeds), so colleagues can add it in a click.
    pub shared: bool,
    /// The codebase "Ask the agent" and "Create a skill" open their chat in (a codebase id; blank: ask, else the first).
    /// Each person's own - blanked when the feed is shared.
    pub codebase: String,
    /// The feed's monitoring agent: off unless switched on.
    pub agent: FeedAgent,
}

/// What the monitoring agent is told when the user has not written their own instructions (asked for: "default can be
/// dismiss information and success messages with agentic comment on why it took that decision"). The reply format is
/// added by the executor after whatever is here, so editing this cannot break reading the answer.
pub const DEFAULT_AGENT_PROMPT: &str = "You watch an alert feed for a team. For each alert, decide what to do with it.\n\
- Dismiss information and success messages: completed, recovered, back to normal, OK, all clear - nobody needs to act on them.\n\
- Keep everything that reports a failure, an error, a warning or anything that may need a person, even when you are unsure.\n\
- When an alert says a problem is over (recovered, back to normal, resolved) and its \"earlier\" list holds that problem, dismiss it and list the problem in \"resolves\".\n\
- When a problem is usual at this time of day by its \"usual\" history - most days, around this hour - snooze it until it normally clears; otherwise keep it.\n\
- Never dismiss an alert only because it has happened before.\n\
Say in one sentence why you decided each one, in words a colleague will understand.";

/// A feed's monitoring agent (asked for: "an option to enable agentic monitoring, where user can assign an agent (with
/// related system prompt)"). It decides only for alerts at `levels`; anything else is never sent to it.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct FeedAgent {
    pub enabled: bool,
    /// A provider profile of the settings monitoring runs with; blank: the active one.
    pub profile_id: String,
    /// A model of that provider; blank: the profile's own.
    pub model: String,
    /// What it is told: blank means `DEFAULT_AGENT_PROMPT`.
    pub prompt: String,
    /// The levels it may decide for. By default information and all clear only, so a problem is never dismissed by it.
    pub levels: Vec<Level>,
    /// May dismiss an earlier problem from the same source that a later alert says is over (with a decision model set
    /// up, only once it confirms).
    pub resolve_problems: bool,
    /// May snooze a problem that, by the feed's history, usually comes around this time of day - also at levels it does
    /// not otherwise decide for, where snoozing is all it may do (with a decision model, only once it confirms).
    pub snooze_usual: bool,
    /// May look a failed AutoSys job up again every so often and dismiss its alert once the job has run successfully (asked
    /// for: "recheck the job status using autosys tools to auto clear it") - at any level, since AutoSys says so and a model
    /// confirms the alert is about that run. Does nothing while AutoSys is not connected.
    pub check_jobs: bool,
    /// A skill whose text the agent is given with every batch, after its instructions (asked for: "assign generic skill for
    /// agentic monitoring, so that it can take care of basic things by using that skill"). Blank: none. Shared with the feed.
    pub skill: String,
    /// Tools it may use while deciding, by name - granted in the feed's settings the way a schedule's are, the tick being
    /// the approval; the dialog starts with the tools this person's scheduled jobs may use ticked (asked for: "tools used
    /// by scheduled run can be used by agentic monitoring as well"). Each person's own: never shared with the feed.
    pub tools: Vec<String>,
    /// The person has chosen the tools (even none), so the dialog no longer starts from the scheduled jobs' ones.
    pub tools_chosen: bool,
}

impl Default for FeedAgent {
    fn default() -> Self {
        FeedAgent { enabled: false, profile_id: String::new(), model: String::new(), prompt: DEFAULT_AGENT_PROMPT.into(), levels: vec![Level::Blue, Level::Green, Level::Grey], resolve_problems: true, snooze_usual: true, check_jobs: true, skill: String::new(), tools: Vec::new(), tools_chosen: false }
    }
}

impl FeedAgent {
    pub fn prompt_to_send(&self) -> &str {
        if self.prompt.trim().is_empty() {
            DEFAULT_AGENT_PROMPT
        } else {
            &self.prompt
        }
    }
}

/// What somebody did with an alert, as the team's index recorded it (`kind: action`), shown beside the alert.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct ActionNote {
    /// acknowledge, unacknowledge, snooze, unsnooze, dismiss, restore.
    pub action: String,
    /// "Name (user id)".
    pub by: String,
    pub by_id: String,
    /// Epoch seconds.
    pub at: i64,
    pub comment: Option<String>,
    /// Decided by the feed's monitoring agent on that person's computer.
    pub agent: bool,
    pub until: Option<i64>,
}

/// What the monitoring agent decided about an alert here, and why.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct AgentNote {
    /// dismiss, acknowledge or keep.
    pub action: String,
    pub comment: String,
    pub at: i64,
}

/// A colleague's action applied to this person's alert, for a feed whose actions apply to everyone. Only what that
/// action means changes - a dismissal dismisses, a restore restores - and acknowledging or snoozing touches only
/// problems, as it does by hand. True when the alert changed.
pub fn apply_shared_action(feed: &Feed, alert: &mut Alert, note: &ActionNote, now: i64) -> bool {
    if !feed.shared_actions || (note.agent && !feed.shared_agent_actions) {
        return false;
    }
    let before = (alert.dismissed, alert.acked_at, alert.acked_until, alert.snoozed_until);
    match note.action.as_str() {
        "dismiss" => alert.dismissed = true,
        "restore" => {
            alert.dismissed = false;
            alert.acked_at = None;
            alert.acked_until = None;
            alert.snoozed_until = None;
        }
        "acknowledge" if alert.level.needs_attention() && note.until.map_or(true, |u| u > now) => {
            alert.acked_at = Some(note.at);
            alert.acked_until = note.until;
        }
        "unacknowledge" => {
            alert.acked_at = None;
            alert.acked_until = None;
        }
        "snooze" if alert.level.needs_attention() && note.until.map_or(false, |u| u > now) => alert.snoozed_until = note.until,
        "unsnooze" => alert.snoozed_until = None,
        _ => {}
    }
    before != (alert.dismissed, alert.acked_at, alert.acked_until, alert.snoozed_until)
}

/// The title as compared to decide the same alert - core's `normaliseAlertTitle`, case for case (`NORMALISE_CASES`):
/// lower case; GUIDs, long hex ids, dates, times and standalone numbers replaced; words never touched.
pub fn normalise_title(title: &str) -> String {
    let lower = title.to_lowercase();
    let chars: Vec<char> = lower.chars().collect();
    let mut out = String::with_capacity(lower.len());
    let mut i = 0;
    let is_word = |c: char| c.is_alphanumeric() || c == '_';
    let hex = |c: char| c.is_ascii_hexdigit();
    while i < chars.len() {
        let before_ok = i == 0 || !is_word(chars[i - 1]);
        if before_ok {
            // A GUID: 8-4-4-4-12 hex.
            let groups = [8usize, 4, 4, 4, 12];
            let mut j = i;
            let mut guid = true;
            for (n, len) in groups.iter().enumerate() {
                if j + len > chars.len() || !chars[j..j + len].iter().all(|c| hex(*c)) {
                    guid = false;
                    break;
                }
                j += len;
                if n < 4 {
                    if j >= chars.len() || chars[j] != '-' {
                        guid = false;
                        break;
                    }
                    j += 1;
                }
            }
            if guid && (j == chars.len() || !is_word(chars[j])) {
                out.push_str("<id>");
                i = j;
                continue;
            }
            if chars[i].is_ascii_digit() {
                if let Some((end, kind)) = date_or_time(&chars, i) {
                    out.push_str(kind);
                    i = end;
                    continue;
                }
            }
            // A long hex id: 8 or more hex characters with a digit and a letter.
            let mut j = i;
            while j < chars.len() && hex(chars[j]) {
                j += 1;
            }
            if j - i >= 8 && (j == chars.len() || !is_word(chars[j])) && chars[i..j].iter().any(|c| c.is_ascii_digit()) && chars[i..j].iter().any(|c| c.is_ascii_alphabetic()) {
                out.push_str("<id>");
                i = j;
                continue;
            }
            // A standalone number: digits, groups after . or , - not followed by a letter.
            let start = i;
            let mut j = i;
            if (chars[j] == '-' || chars[j] == '+') && j + 1 < chars.len() && chars[j + 1].is_ascii_digit() {
                j += 1;
            }
            if j < chars.len() && chars[j].is_ascii_digit() {
                while j < chars.len() && chars[j].is_ascii_digit() {
                    j += 1;
                }
                while j + 1 < chars.len() && (chars[j] == '.' || chars[j] == ',') && chars[j + 1].is_ascii_digit() {
                    j += 1;
                    while j < chars.len() && chars[j].is_ascii_digit() {
                        j += 1;
                    }
                }
                if j == chars.len() || !(chars[j].is_alphabetic() || chars[j] == '_') {
                    out.push_str("<n>");
                    i = j;
                    continue;
                }
                // Part of a name: written as it is.
                out.extend(&chars[start..j]);
                i = j;
                continue;
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// A date (`2026-12-19`, `19/12/2026`), a time (`03:14`, `03:14:05`, `3:14 pm`) or an ISO date-time at `i`.
fn date_or_time(chars: &[char], i: usize) -> Option<(usize, &'static str)> {
    let digits = |from: usize| -> usize {
        let mut j = from;
        while j < chars.len() && chars[j].is_ascii_digit() {
            j += 1;
        }
        j - from
    };
    let after_ok = |j: usize| j == chars.len() || !(chars[j].is_alphanumeric() || chars[j] == '_');
    // A time: h:mm[:ss[.fff]][ am|pm].
    let time_at = |from: usize| -> Option<usize> {
        let h = digits(from);
        if !(1..=2).contains(&h) || from + h >= chars.len() || chars[from + h] != ':' || digits(from + h + 1) != 2 {
            return None;
        }
        let mut j = from + h + 3;
        if j + 2 < chars.len() + 0 && j < chars.len() && chars[j] == ':' && digits(j + 1) == 2 {
            j += 3;
            if j < chars.len() && (chars[j] == '.' || chars[j] == ',') && digits(j + 1) > 0 {
                j += 1 + digits(j + 1);
            }
        }
        let mut k = j;
        if k < chars.len() && chars[k] == ' ' {
            k += 1;
        }
        if k + 1 < chars.len() && (chars[k] == 'a' || chars[k] == 'p') && chars[k + 1] == 'm' && after_ok(k + 2) {
            return Some(k + 2);
        }
        Some(j)
    };
    let first = digits(i);
    // yyyy-mm-dd, then perhaps T/space and a time and a zone.
    if first == 4 && i + 4 < chars.len() && matches!(chars[i + 4], '-' | '/' | '.') {
        let sep = chars[i + 4];
        let m = digits(i + 5);
        if (1..=2).contains(&m) && i + 5 + m < chars.len() && chars[i + 5 + m] == sep {
            let d = digits(i + 6 + m);
            if (1..=2).contains(&d) {
                let end = i + 6 + m + d;
                if sep == '-' && d == 2 && m == 2 && end < chars.len() && (chars[end] == 't' || chars[end] == ' ') {
                    if let Some(mut j) = time_at(end + 1) {
                        if j < chars.len() && chars[j] == 'z' {
                            j += 1;
                        } else if j < chars.len() && (chars[j] == '+' || chars[j] == '-') && digits(j + 1) >= 2 {
                            j += 1 + digits(j + 1);
                            if j < chars.len() && chars[j] == ':' && digits(j + 1) == 2 {
                                j += 3;
                            }
                        }
                        if after_ok(j) {
                            return Some((j, "<time>"));
                        }
                    }
                }
                if after_ok(end) {
                    return Some((end, "<date>"));
                }
            }
        }
    }
    // dd/mm/yyyy (or dd-mm-yy).
    if (1..=2).contains(&first) && i + first < chars.len() && matches!(chars[i + first], '-' | '/' | '.') {
        let sep = chars[i + first];
        let m = digits(i + first + 1);
        if (1..=2).contains(&m) && i + first + 1 + m < chars.len() && chars[i + first + 1 + m] == sep {
            let y = digits(i + first + 2 + m);
            let end = i + first + 2 + m + y;
            if (2..=4).contains(&y) && after_ok(end) {
                return Some((end, "<date>"));
            }
        }
    }
    if let Some(j) = time_at(i) {
        if after_ok(j) {
            return Some((j, "<time>"));
        }
    }
    None
}

/// What makes two alerts the same alert - core's `alertSignature`: the key, else the source and the normalised title.
pub fn signature(alert: &Alert) -> String {
    match alert.same_key.as_deref().map(str::trim).filter(|k| !k.is_empty()) {
        Some(key) => format!("k:{}", key.to_lowercase()),
        None => format!("t:{}|{}", alert.source.trim().to_lowercase(), normalise_title(&alert.title)),
    }
}

/// How many actions are kept per alert (newest).
pub const ACTIONS_KEPT: usize = 20;

/// An action read from the team's index, added to its alert unless already there. True when it was new.
pub fn add_action(alert: &mut Alert, note: ActionNote) -> bool {
    if alert.actions.iter().any(|a| a.at == note.at && a.action == note.action && a.by_id == note.by_id) {
        return false;
    }
    alert.actions.push(note);
    alert.actions.sort_by(|a, b| b.at.cmp(&a.at));
    alert.actions.truncate(ACTIONS_KEPT);
    true
}

/// What the feed's own index says came before an alert: how often the same alert (title and source), when first and
/// last, and how many others were alike. Read when the alert is opened.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Past {
    pub same: u32,
    /// The count reached the search's limit: "at least".
    pub more: bool,
    pub first: Option<i64>,
    pub last: Option<i64>,
    pub similar: u32,
    /// The alike alerts grouped into kinds (words or meaning, and the decision model's "same problem" where it judged), as
    /// core's `pastFromFeed`/`alertPast` give them - shown in the window as they are.
    pub kinds: Vec<Value>,
}

impl Default for Feed {
    fn default() -> Self {
        Feed {
            name: String::new(),
            title: String::new(),
            store_id: String::new(),
            index: String::new(),
            time_field: "@timestamp".into(),
            html_field: "html".into(),
            severity_field: "severity".into(),
            title_field: String::new(),
            source_field: "source".into(),
            skill_field: String::new(),
            key_field: String::new(),
            meanings: false,
            meanings_store: String::new(),
            query: String::new(),
            every_secs: 60,
            skill: None,
            source_skills: BTreeMap::new(),
            severity_map: BTreeMap::new(),
            open_hours: 24,
            notify_from: Level::Amber,
            mode: None,
            first_hours: 24,
            shared_actions: false,
            shared_agent_actions: false,
            enabled: true,
            message_format: "auto".into(),
            shared: false,
            codebase: String::new(),
            agent: FeedAgent::default(),
        }
    }
}

impl Feed {
    /// Why it cannot be saved, as a sentence; None when it can.
    pub fn problem(&self) -> Option<String> {
        if self.name.is_empty() || !self.name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') || self.name.len() > 60 {
            return Some("Name the feed with letters, digits and dashes (it is its id).".into());
        }
        if self.store_id.trim().is_empty() {
            return Some("Choose the OpenSearch connection the alerts are in.".into());
        }
        let index = self.index.trim();
        if index.is_empty() || index.contains("..") || !index.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || "._-*+".contains(c)) {
            return Some("Name the index in lower case (wildcards allowed, like alerts-*).".into());
        }
        if self.time_field.trim().is_empty() || self.severity_field.trim().is_empty() || self.html_field.trim().is_empty() {
            return Some("Choose the index fields holding the time, the severity and the message.".into());
        }
        if !["auto", "html", "text"].contains(&self.message_format.as_str()) {
            return Some("Say whether the message is HTML, plain text, or to be detected.".into());
        }
        if self.every_secs < 15 || self.every_secs > 86_400 {
            return Some("Poll between every 15 seconds and once a day.".into());
        }
        if self.agent.enabled && self.agent.levels.is_empty() {
            return Some("Choose at least one level the monitoring agent may decide for.".into());
        }
        if self.agent.prompt.chars().count() > 8000 {
            return Some("Keep the monitoring agent's instructions under 8,000 characters.".into());
        }
        None
    }

    /// What the executor's `alertFeed` request is given.
    pub fn spec(&self) -> Value {
        serde_json::json!({
            "index": self.index.trim(), "timeField": self.time_field, "htmlField": self.html_field,
            "severityField": self.severity_field, "titleField": self.title_field, "sourceField": self.source_field,
            "skillField": self.skill_field, "keyField": self.key_field, "query": self.query, "messageFormat": self.message_format,
            "feed": self.name,
            "meaningsStore": if self.meanings { self.meanings_store.trim() } else { "" },
        })
    }

    pub fn shown_title(&self) -> String {
        if self.title.trim().is_empty() {
            self.name.replace(['-', '_'], " ")
        } else {
            self.title.clone()
        }
    }

    /// The skill for an alert: the one it names itself, its source's, then the feed's. None: no skill explains it.
    pub fn skill_for(&self, alert: &Alert) -> Option<String> {
        alert
            .skill
            .clone()
            .filter(|s| !s.trim().is_empty())
            .or_else(|| self.source_skills.iter().find(|(k, _)| k.eq_ignore_ascii_case(&alert.source)).map(|(_, v)| v.clone()))
            .or_else(|| self.skill.clone())
            .filter(|s| !s.trim().is_empty())
    }

    /// A severity word as a colour: the feed's own words first, then the usual ones. Unknown words are purple ("cannot
    /// tell"), which shows rather than hides them.
    pub fn level_of(&self, severity: &str) -> Level {
        let word = severity.trim().to_ascii_lowercase();
        if let Some(level) = self.severity_map.get(&word) {
            return *level;
        }
        severity_level(&word)
    }
}

/// The usual severity words of alerting systems, as Fire Code's colours.
pub fn severity_level(word: &str) -> Level {
    let word = word.trim().to_ascii_lowercase();
    match word.as_str() {
        "critical" | "crit" | "fatal" | "emergency" | "emerg" | "high" | "sev1" | "sev-1" | "p1" | "major" | "error" | "err" | "severe" | "down" => Level::Red,
        "warning" | "medium" | "minor" | "sev2" | "sev-2" | "sev3" | "sev-3" | "p2" | "p3" | "degraded" => Level::Amber,
        "low" | "notice" | "informational" | "sev4" | "sev-4" | "p4" | "p5" | "debug" | "trace" => Level::Blue,
        "resolved" | "clear" | "cleared" | "recovered" | "up" | "normal" => Level::Green,
        other => Level::parse(other).unwrap_or(Level::Purple),
    }
}

/// A group on the dashboard: monitors (`m:<name>`) and feeds (`f:<name>`) bundled under a name, kept here or shared with
/// the team through its OpenSearch history (`shared`).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Group {
    pub id: String,
    pub name: String,
    pub color: Option<String>,
    pub members: Vec<String>,
    pub shared: bool,
    pub by: Option<String>,
    pub at: Option<i64>,
    /// The group it sits in (asked for: "group groups ... like folder inside a folder, more levels if needed"); none at
    /// the top. A parent that is not here - a colleague's shared group inside a group only they keep - counts as none.
    pub parent: Option<String>,
}

/**
 * The group `id` sits in, as the dashboard shows it: its `parent` when that group exists and following parents up from
 * it never comes back to `id`; otherwise none - the top level.
 */
pub fn group_parent<'a>(groups: &'a [Group], id: &str) -> Option<&'a str> {
    let parent = groups.iter().find(|g| g.id == id)?.parent.as_deref()?;
    let mut seen = vec![id];
    let mut at = parent;
    loop {
        if seen.contains(&at) {
            return None;
        }
        let g = groups.iter().find(|g| g.id == at)?;
        seen.push(at);
        match g.parent.as_deref() {
            Some(next) => at = next,
            None => return Some(parent),
        }
    }
}

/** Why `id` cannot be put inside `parent`: not a group here, itself, or one of the groups inside it. */
pub fn group_parent_problem(groups: &[Group], id: &str, parent: &str) -> Option<String> {
    if parent == id {
        return Some("A group cannot sit inside itself.".into());
    }
    let Some(target) = groups.iter().find(|g| g.id == parent) else {
        return Some("That group is not here any more.".into());
    };
    // Walking up from the new parent must not reach the group being moved: that would put it inside its own folder.
    let mut at = Some(target.id.as_str());
    let mut steps = 0;
    while let Some(current) = at {
        if current == id {
            return Some(format!("\"{}\" is inside this group, so this group cannot go inside it.", target.name));
        }
        steps += 1;
        if steps > groups.len() {
            break;
        }
        at = group_parent(groups, current);
    }
    None
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct FeedsFile {
    pub feeds: Vec<Feed>,
    pub groups: Vec<Group>,
}

/// One alert, as Fire Code keeps it. Its HTML is in a file of its own (`html_file`), not in memory.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Alert {
    /// Fire Code's own key for it: a hash of the document's id (safe in a file name and a page).
    pub key: String,
    /// The document's id in the index.
    pub doc: String,
    /// Epoch milliseconds.
    pub at: i64,
    pub severity: String,
    pub level: Level,
    pub title: String,
    pub source: String,
    pub skill: Option<String>,
    /// The feed's same-alert key, when it maps one.
    pub same_key: Option<String>,
    pub fields: BTreeMap<String, String>,
    /// When Fire Code first read it (epoch seconds).
    pub first_seen: i64,
    /// Opened in the alerts window.
    pub seen: bool,
    /// Acknowledged: when, and until when (None: for good).
    pub acked_at: Option<i64>,
    pub acked_until: Option<i64>,
    pub dismissed: bool,
    pub snoozed_until: Option<i64>,
    /// A short text form of the HTML, for search and for the agent.
    pub text: String,
    /// What the message was in the index: `html` or `text` (empty for alerts read before Fire Code 0.150.0).
    pub format: String,
    /// Put out of view by the user (asked for: hide several, see the hidden ones, make them visible again). A hidden
    /// alert colours nothing and notifies nothing, like a dismissed one, and is listed only under Hidden.
    pub hidden: bool,
    /// Shown from the agent's repair of its HTML (`<key>.agent.html`) rather than as recorded (asked for: an alert that
    /// does not display properly, fixed by the agent). The recorded HTML is kept and can be shown again.
    pub repaired: bool,
    /// Words of the recorded alert missing from the repair, when any - said beside it, since it is the model's text.
    pub repair_missing: Vec<String>,
    /// What came before it, from the feed's index: None until it has been opened.
    pub past: Option<Past>,
    /// What people (and monitoring agents) did with it, from the team's index - newest first.
    pub actions: Vec<ActionNote>,
    /// What this computer's monitoring agent decided, and why.
    pub agent_note: Option<AgentNote>,
    /// Sent to the monitoring agent: not sent again by itself, unless that request failed or gave no decision for it.
    pub triaged: bool,
    /// How many times it was sent, and when last (epoch seconds).
    pub agent_tries: u32,
    pub agent_sent_at: Option<i64>,
    /// What AutoSys said about its job, once it was looked up.
    pub job_watch: Option<JobWatch>,
}

/// An alert's AutoSys job as last seen. No jobs: it is not about one, and is not looked up again.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct JobWatch {
    pub jobs: Vec<String>,
    /// Each job's run as last seen (`jobCheck.ts`): only a different one can end the problem.
    pub seen: BTreeMap<String, String>,
    pub state: String,
    pub at: i64,
}

/// Whether an open problem's job should be looked up now: soon and often at first, then less, for three days.
pub fn job_check_due(a: &Alert, since: i64, now: i64) -> bool {
    if !a.level.needs_attention() || a.dismissed || a.hidden || person_acted(a) || a.first_seen < since {
        return false;
    }
    let age = now - a.at / 1000;
    if age > 3 * 86_400 {
        return false;
    }
    match &a.job_watch {
        None => true,
        Some(w) if w.jobs.is_empty() => false,
        Some(w) => now - w.at >= if age < 3600 { 300 } else if age < 6 * 3600 { 900 } else { 1800 },
    }
}

/// What AutoSys said, applied: the job kept beside each alert, and a problem whose job has recovered dismissed - unless
/// somebody did something with it meanwhile. Returns the alerts changed and the actions to record, as `apply_decisions`.
pub fn apply_job_checks(data: &mut FeedData, results: &[Value], now: i64) -> (Vec<String>, Vec<(String, String, String, Option<i64>)>) {
    let mut changed = Vec::new();
    let mut actions = Vec::new();
    for r in results {
        let Some(key) = r.get("key").and_then(Value::as_str) else { continue };
        let Some(a) = data.alerts.iter_mut().find(|a| a.key == key) else { continue };
        a.job_watch = Some(JobWatch {
            jobs: serde_json::from_value(r.get("jobs").cloned().unwrap_or_default()).unwrap_or_default(),
            seen: serde_json::from_value(r.get("seen").cloned().unwrap_or_default()).unwrap_or_default(),
            state: r.get("state").and_then(Value::as_str).unwrap_or("").chars().take(500).collect(),
            at: now,
        });
        changed.push(key.to_string());
        if r.get("over").and_then(Value::as_bool) != Some(true) || a.dismissed || a.hidden || person_acted(a) {
            continue;
        }
        let comment: String = r.get("comment").and_then(Value::as_str).unwrap_or("Its AutoSys job has run successfully since.").chars().take(500).collect();
        a.dismissed = true;
        a.agent_note = Some(AgentNote { action: "dismiss".into(), comment: comment.clone(), at: now });
        actions.push((key.to_string(), "dismiss".to_string(), comment, None));
    }
    (changed, actions)
}

impl Default for Level {
    fn default() -> Self {
        Level::Purple
    }
}

/// What state an alert is in now, as the window filters and the tile counts it.
pub fn alert_state(a: &Alert, now: i64, open_hours: u32) -> &'static str {
    if a.hidden {
        "hidden"
    } else if a.dismissed {
        "dismissed"
    } else if !a.level.needs_attention() {
        // Information and all-clear (asked for: "no need to make user acknowledge for good statuses or information
        // statuses, it's only needed for problems"): shown, never open, never waiting for anybody.
        "info"
    } else if a.acked_at.is_some() && a.acked_until.map(|u| u > now).unwrap_or(true) {
        "acknowledged"
    } else if a.snoozed_until.map(|u| u > now).unwrap_or(false) {
        "snoozed"
    } else if open_hours > 0 && now - a.at / 1000 > open_hours as i64 * 3600 {
        "older"
    } else {
        "open"
    }
}

/// Whether an alert that just arrived is one this feed notifies about. Information and all clear are never "open", so
/// they are asked about by themselves (reported: "All clear and worse" sent nothing for an information alert) - with the
/// same age limit, so an old one arriving late is shown, not announced.
pub fn tells(feed: &Feed, a: &Alert, now: i64) -> bool {
    a.level >= feed.notify_from
        && a.level > Level::Grey
        && match alert_state(a, now, feed.open_hours) {
            "open" => true,
            "info" => feed.open_hours == 0 || now - a.at / 1000 <= feed.open_hours as i64 * 3600,
            _ => false,
        }
}

/// The feed as its notifications see it: every level when the settings say every alert is told.
pub fn telling_feed(feed: &Feed, settings: &crate::monitor::Settings) -> Feed {
    let mut feed = feed.clone();
    if settings.notify_all_alerts {
        feed.notify_from = Level::Green;
    }
    feed
}

/// How far back each read looks past the newest alert it has: one written to the index late, with an earlier time, was
/// otherwise never shown or told. Alerts already here are known by their key.
const LATE_BY_MS: i64 = 5 * 60 * 1000;

/// The time (epoch ms) to read a feed from. Never later than now, so one alert dated in the future does not keep out
/// everything after it; while a long backlog is read page by page (`catching_up`) it goes on from where it was.
pub fn read_from(cursor: Option<i64>, first_hours: u32, catching_up: bool, now: i64) -> i64 {
    match cursor {
        Some(at) => at.min(now * 1000) - if catching_up { 0 } else { LATE_BY_MS },
        None => (now - first_hours.max(1) as i64 * 3600) * 1000,
    }
}

/// A feed's alerts and what has happened to them.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct FeedData {
    /// The newest alert time read (epoch ms): the next poll reads from here.
    pub cursor: Option<i64>,
    pub last_poll: Option<i64>,
    pub last_error: Option<String>,
    pub skipped: Vec<String>,
    /// What people did, read from the team's index up to here (epoch seconds).
    pub actions_cursor: Option<i64>,
    /// Why what people did could not be read or recorded last time; None when it worked.
    pub actions_error: Option<String>,
    /// Why the monitoring agent could not decide last time; None when it worked.
    pub agent_error: Option<String>,
    /// When the monitoring agent was switched on (epoch seconds): it decides about alerts that arrived since, never the
    /// ones already there.
    pub agent_since: Option<i64>,
    pub snooze_until: Option<i64>,
    pub paused: bool,
    /// The first poll has been made: alerts it found were not notified one by one.
    pub polled_once: bool,
    pub notified_at: Option<i64>,
    pub alerts: Vec<Alert>,
}

impl FeedData {
    /// The worst level among open alerts; green when none; purple when the last poll failed; grey before any poll.
    pub fn level(&self, feed: &Feed, now: i64) -> Level {
        if self.last_error.is_some() {
            return Level::Purple;
        }
        if self.last_poll.is_none() {
            return Level::Grey;
        }
        self.alerts.iter().filter(|a| alert_state(a, now, feed.open_hours) == "open").map(|a| a.level).max().unwrap_or(Level::Green)
    }
    /// The alert a feed's colour stands for: the newest of its worst open ones. The tile names this one (reported: a
    /// success that arrived after warnings was shown as the text of the amber tile, so it read as a warning).
    pub fn worst_open(&self, feed: &Feed, now: i64) -> Option<&Alert> {
        self.alerts.iter().filter(|a| alert_state(a, now, feed.open_hours) == "open").max_by_key(|a| (a.level, a.at))
    }
    /// The newest alert still shown: not one the user hid or dismissed.
    pub fn newest_shown(&self) -> Option<&Alert> {
        self.alerts.iter().filter(|a| !a.hidden && !a.dismissed).max_by_key(|a| a.at)
    }
    pub fn open(&self, feed: &Feed, now: i64) -> usize {
        self.alerts.iter().filter(|a| alert_state(a, now, feed.open_hours) == "open").count()
    }
}

/// The key of a document's alert: short, stable, safe anywhere.
pub fn alert_key(feed: &str, doc: &str) -> String {
    let digest = Sha256::digest(format!("{feed}\u{0}{doc}").as_bytes());
    digest.iter().take(8).map(|b| format!("{b:02x}")).collect()
}

/// HTML as plain text: tags dropped, entities for the common characters, whitespace folded. For search and the agent.
pub fn html_text(html: &str) -> String {
    let mut out = String::with_capacity(html.len().min(8192));
    let mut in_tag = false;
    let mut skip_until: Option<&str> = None;
    let lower = html.to_ascii_lowercase();
    let mut i = 0;
    let bytes = html.as_bytes();
    while i < bytes.len() {
        if let Some(end) = skip_until {
            if lower[i..].starts_with(end) {
                i += end.len();
                skip_until = None;
            } else {
                i += 1;
            }
            continue;
        }
        let c = bytes[i];
        if c == b'<' {
            if lower[i..].starts_with("<script") {
                skip_until = Some("</script>");
            } else if lower[i..].starts_with("<style") {
                skip_until = Some("</style>");
            } else if lower[i..].starts_with("<br") || lower[i..].starts_with("<p") || lower[i..].starts_with("<tr") || lower[i..].starts_with("<li") || lower[i..].starts_with("<div") {
                out.push(' ');
            }
            in_tag = true;
            i += 1;
            continue;
        }
        if c == b'>' && in_tag {
            in_tag = false;
            out.push(' ');
            i += 1;
            continue;
        }
        if !in_tag {
            let ch = html[i..].chars().next().unwrap_or(' ');
            out.push(ch);
            i += ch.len_utf8();
        } else {
            i += 1;
        }
    }
    let decoded = out.replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&amp;", "&");
    decoded.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// New alerts from a poll merged in: unknown ids added (already-known ones left as they are, with what the user did),
/// the cursor moved to the newest, old ones dropped. Returns the keys added.
#[cfg(test)]
pub fn merge(feed: &Feed, data: &mut FeedData, polled: &[Value], now: i64) -> Vec<String> {
    merge_counting(feed, data, polled, now).0
}

/// `merge`, also saying which alerts left (past the limits) - the window is told what changed, never sent everything.
pub fn merge_counting(feed: &Feed, data: &mut FeedData, polled: &[Value], now: i64) -> (Vec<String>, Vec<String>) {
    let mut added = Vec::new();
    let mut known: std::collections::HashSet<String> = data.alerts.iter().map(|a| a.key.clone()).collect();
    for raw in polled {
        let doc = raw.get("id").and_then(Value::as_str).unwrap_or("").to_string();
        if doc.is_empty() {
            continue;
        }
        let at = raw.get("at").and_then(Value::as_i64).unwrap_or(0);
        data.cursor = Some(data.cursor.unwrap_or(0).max(at));
        let key = alert_key(&feed.name, &doc);
        if !known.insert(key.clone()) {
            continue;
        }
        let severity = raw.get("severity").and_then(Value::as_str).unwrap_or("unknown").to_string();
        let html = raw.get("html").and_then(Value::as_str).unwrap_or("");
        let fields = raw
            .get("fields")
            .and_then(Value::as_object)
            .map(|o| o.iter().filter_map(|(k, v)| v.as_str().map(|s| (k.clone(), s.to_string()))).collect())
            .unwrap_or_default();
        data.alerts.push(Alert {
            key: key.clone(),
            doc,
            at,
            level: feed.level_of(&severity),
            severity,
            title: raw.get("title").and_then(Value::as_str).unwrap_or("").to_string(),
            source: raw.get("source").and_then(Value::as_str).unwrap_or("").to_string(),
            skill: raw.get("skill").and_then(Value::as_str).map(String::from),
            same_key: raw.get("sameKey").and_then(Value::as_str).filter(|k| !k.is_empty()).map(String::from),
            fields,
            first_seen: now,
            text: html_text(html).chars().take(TEXT_KEPT).collect(),
            format: raw.get("format").and_then(Value::as_str).unwrap_or("").to_string(),
            ..Default::default()
        });
        added.push(key);
    }
    data.alerts.sort_by(|a, b| b.at.cmp(&a.at));
    let oldest = (now - KEEP_DAYS * 86_400) * 1000;
    let mut removed: Vec<String> = Vec::new();
    data.alerts.retain(|a| {
        let keep = a.at >= oldest;
        if !keep {
            removed.push(a.key.clone());
        }
        keep
    });
    if data.alerts.len() > KEEP_ALERTS {
        removed.extend(data.alerts.drain(KEEP_ALERTS..).map(|a| a.key));
    }
    let gone: std::collections::HashSet<&String> = removed.iter().collect();
    added.retain(|k| !gone.contains(k));
    (added, removed)
}

/// An alert's whole message as text, from its file - the kept `text` is only an excerpt. For the agent.
pub fn full_text(root: &Path, feed: &str, alert: &Alert) -> String {
    std::fs::read_to_string(html_path(root, feed, &alert.key)).map(|h| html_text(&h)).unwrap_or_else(|_| alert.text.clone())
}

/// What the monitoring agent may do with an alert: at a level it decides for, anything (acknowledging and snoozing only
/// problems); a problem outside those levels only snoozed, and only when it may snooze usual alerts. None: not sent.
pub fn agent_allows(agent: &FeedAgent, level: Level) -> Option<Vec<&'static str>> {
    if agent.levels.contains(&level) {
        Some(if level.needs_attention() { vec!["dismiss", "acknowledge", "snooze", "keep"] } else { vec!["dismiss", "keep"] })
    } else if agent.snooze_usual && level.needs_attention() {
        Some(vec!["snooze", "keep"])
    } else {
        None
    }
}

/// What the agent may do with an alert the user asked it to check again: the press is the user's word, so a problem that
/// proves to be over may be dismissed wherever the feed lets the agent end problems, whatever its level.
pub fn review_allows(agent: &FeedAgent, level: Level) -> Vec<&'static str> {
    if !level.needs_attention() {
        vec!["dismiss", "keep"]
    } else if agent.resolve_problems || agent.levels.contains(&level) {
        vec!["dismiss", "acknowledge", "snooze", "keep"]
    } else {
        agent_allows(agent, level).unwrap_or_else(|| vec!["keep"])
    }
}

/// Names in a text that point at one thing - a job, a host, a file: words with an underscore, or letters with digits.
/// Dates and times are not names.
fn names_in(text: &str) -> std::collections::HashSet<String> {
    text.split(|c: char| !(c.is_alphanumeric() || matches!(c, '_' | '-' | '.')))
        .map(|w| w.trim_matches(|c| matches!(c, '-' | '.' | '_')).to_lowercase())
        .filter(|w| w.len() >= 6 && w.chars().filter(|c| c.is_alphabetic()).count() >= 3 && (w.contains('_') || w.chars().any(|c| c.is_ascii_digit())))
        .collect()
}

/// How likely two alerts are about the same thing; 0 when nothing says so. One source, one mapped key, or a job or host
/// named in both titles (reported: a job's success did not clear its failure - the two need not share a source, and
/// where every job has one source, its newest five problems need not include this job's).
struct About {
    source: String,
    key: Option<String>,
    title: std::collections::HashSet<String>,
    all: std::collections::HashSet<String>,
}
impl About {
    fn of(a: &Alert) -> About {
        let title = names_in(&a.title);
        let mut all = names_in(&a.text);
        all.extend(title.iter().cloned());
        About { source: a.source.trim().to_lowercase(), key: a.same_key.as_deref().map(|k| k.trim().to_lowercase()).filter(|k| !k.is_empty()), title, all }
    }
    fn score(&self, other: &Alert) -> usize {
        let other = About::of(other);
        let same_key = self.key.is_some() && self.key == other.key;
        let same_source = self.source == other.source;
        let titles = self.title.intersection(&other.title).count();
        if !same_key && !same_source && titles == 0 {
            return 0;
        }
        let named = self.title.intersection(&other.all).count() + other.title.intersection(&self.all).count();
        1 + if same_key { 100 } else { 0 } + titles.min(3) * 20 + named.min(6) * 5 + if same_source { 3 } else { 0 }
    }
}

/// Most related first, then as given.
fn most_related<'a>(about: &About, found: Vec<&'a Alert>, keep: usize) -> Vec<&'a Alert> {
    let mut scored: Vec<(usize, &Alert)> = found.into_iter().map(|e| (about.score(e), e)).filter(|(s, _)| *s > 0).collect();
    scored.sort_by(|x, y| y.0.cmp(&x.0));
    scored.truncate(keep);
    scored.into_iter().map(|(_, e)| e).collect()
}

/// Somebody - not a monitoring agent - did something with it: an agent leaves it alone. An agent's own snooze does not
/// count, or a problem it had put off as usual could never be cleared by the success that followed.
pub fn person_acted(a: &Alert) -> bool {
    a.actions.iter().any(|n| !n.agent) || (a.acked_at.is_some() && a.agent_note.as_ref().map(|n| n.action != "acknowledge").unwrap_or(true))
}

/// Alerts about the same thing that came at the same time or after it, within a week: what may show the problem is over.
/// Successes and information first.
pub fn later_related<'a>(alerts: &'a [Alert], alert: &Alert) -> Vec<&'a Alert> {
    let mut found: Vec<&Alert> = alerts.iter().filter(|e| e.key != alert.key && e.at >= alert.at && e.at - alert.at <= 7 * 86_400_000).collect();
    found.sort_by_key(|e| e.at);
    let mut found = most_related(&About::of(alert), found, 30);
    found.sort_by_key(|e| e.level.needs_attention());
    found.truncate(10);
    found
}

/// Why the agent did or did not act on an alert, from what Fire Code recorded and the feed's settings - not from a model
/// (asked for: "question it on why it didn't take certain action"). `{{ms}}` stands for a time, shown in local time by
/// the window and in UTC to the agent.
pub fn agent_facts(feed: &Feed, data: &FeedData, a: &Alert) -> Vec<String> {
    let agent = &feed.agent;
    let mut facts = Vec::new();
    let t = |secs: i64| format!("{{{{{}}}}}", secs * 1000);
    if !agent.enabled {
        facts.push("The monitoring agent is switched off for this feed, so nothing is sent to it by itself.".to_string());
    }
    match &a.agent_note {
        Some(n) => facts.push(format!("The agent's decision here was \"{}\" at {}: {}", n.action, t(n.at), n.comment)),
        None if a.agent_sent_at.is_some() || a.triaged => {
            facts.push(format!("It was sent to the agent{}, but no decision came back.", a.agent_sent_at.map(|s| format!(" at {}", t(s))).unwrap_or_default()))
        }
        None if data.agent_since.map(|s| a.first_seen < s).unwrap_or(false) => facts.push("It arrived before the monitoring agent was switched on, so it was never sent to it.".to_string()),
        None if agent_allows(agent, a.level).is_none() => {
            facts.push(format!("The feed does not let the agent decide about \"{}\" alerts by themselves, so it was not sent on its own.", a.level.meaning()))
        }
        None => {}
    }
    if a.level.needs_attention() && !agent.levels.contains(&a.level) {
        facts.push(format!(
            "At this level the agent may {} by itself. It can be cleared only when a later alert, or its AutoSys job, says the problem is over.",
            if agent.snooze_usual { "only snooze it or keep it" } else { "do nothing" }
        ));
    }
    if a.level.needs_attention() && !agent.resolve_problems {
        facts.push("\"Dismiss a problem a later alert says is over\" is switched off for this feed.".to_string());
    }
    match &a.job_watch {
        Some(w) if !w.jobs.is_empty() => facts.push(format!("Its AutoSys job, last looked up at {}: {}", t(w.at), w.state)),
        Some(_) => facts.push("No job named in it is known to AutoSys, so it is not looked up there.".to_string()),
        None if a.level.needs_attention() && !agent.check_jobs => facts.push("\"Look failed AutoSys jobs up again\" is switched off for this feed.".to_string()),
        None => {}
    }
    if person_acted(a) {
        facts.push("Somebody acknowledged it or did something else with it, and the agent leaves such alerts alone.".to_string());
    }
    if a.level.needs_attention() {
        let later = later_related(&data.alerts, a);
        let over: Vec<&&Alert> = later.iter().filter(|e| !e.level.needs_attention()).collect();
        if over.is_empty() {
            facts.push(format!(
                "No later success or information alert about the same thing has arrived in this feed{}. The agent looks when an alert arrives: a job that recovers without sending one is not noticed until it is checked again.",
                if later.is_empty() { "" } else { ", only further problems" }
            ));
        }
        for e in over.iter().take(3) {
            let mut said = format!("A later alert came at {{{{{}}}}}: \"{}\" ({}, source {}).", e.at, e.title, e.severity, if e.source.is_empty() { "none" } else { &e.source });
            if !e.source.trim().eq_ignore_ascii_case(a.source.trim()) {
                said.push_str(" Its source is a different one.");
            }
            if e.at - a.at > 86_400_000 {
                said.push_str(" It came more than a day later; by itself the agent looks back one day.");
            }
            match &e.agent_note {
                Some(n) => said.push_str(&format!(" The agent decided \"{}\" for it: {}", n.action, n.comment)),
                None if e.agent_sent_at.is_some() || e.triaged => said.push_str(" It was sent to the agent, but no decision came back."),
                None if agent_allows(agent, e.level).is_none() => said.push_str(&format!(" The feed does not let the agent look at \"{}\" alerts, so it never saw this one.", e.level.meaning())),
                None if data.agent_since.map(|s| e.first_seen < s).unwrap_or(false) => said.push_str(" It arrived before the agent was switched on."),
                None => said.push_str(" It has not been sent to the agent."),
            }
            facts.push(said);
        }
    }
    if let Some(error) = &data.agent_error {
        facts.push(format!("The agent's last run on this feed failed: {error}"));
    }
    facts.push(if agent.tools.is_empty() {
        "No tools are ticked for it in the feed's settings, so it can judge only from the alerts, not look at the job or system itself.".to_string()
    } else {
        format!("Tools it may look things up with: {}.", agent.tools.join(", "))
    });
    facts
}

/// Problems still open about the same thing before this alert, within a day, the most related first (up to 10): what a
/// recovery message may say is over (asked for: "an alert which was failing and new alert says that issue is no longer
/// there").
pub fn open_earlier<'a>(alerts: &'a [Alert], alert: &Alert) -> Vec<&'a Alert> {
    let mut found: Vec<&Alert> = alerts
        .iter()
        .filter(|e| e.key != alert.key && e.at <= alert.at && alert.at - e.at <= 86_400_000 && e.level.needs_attention() && !e.dismissed && !e.hidden)
        .collect();
    found.sort_by(|x, y| y.at.cmp(&x.at));
    most_related(&About::of(alert), found, 10)
}

/// The monitoring agent's decisions applied to a feed's alerts: only to alerts it was sent, only an action that alert
/// allows (`agent_allows`), and only where nobody has done anything meanwhile (its note is kept either way). A recovery
/// dismisses an earlier problem only when that problem was sent with the alert (`earlier`: alert key, earlier key) and the
/// feed lets the agent resolve problems. Returns the alerts changed and the actions to record: key, action, comment, until.
pub fn apply_decisions(feed: &Feed, data: &mut FeedData, sent: &[String], earlier: &[(String, String)], decisions: &[Value], now: i64) -> (Vec<String>, Vec<(String, String, String, Option<i64>)>) {
    apply(feed, data, sent, earlier, decisions, now, false)
}

/// The same for a check the user asked for: `review_allows` instead, and also on an alert somebody already handled.
pub fn apply_review(feed: &Feed, data: &mut FeedData, sent: &[String], earlier: &[(String, String)], decisions: &[Value], now: i64) -> (Vec<String>, Vec<(String, String, String, Option<i64>)>) {
    apply(feed, data, sent, earlier, decisions, now, true)
}

fn apply(feed: &Feed, data: &mut FeedData, sent: &[String], earlier: &[(String, String)], decisions: &[Value], now: i64, review: bool) -> (Vec<String>, Vec<(String, String, String, Option<i64>)>) {
    let sent: std::collections::HashSet<&str> = sent.iter().map(String::as_str).collect();
    let mut changed = Vec::new();
    let mut actions = Vec::new();
    for d in decisions {
        let (Some(key), Some(action)) = (d.get("key").and_then(Value::as_str), d.get("action").and_then(Value::as_str)) else { continue };
        if !sent.contains(key) || !["dismiss", "acknowledge", "snooze", "keep"].contains(&action) {
            continue;
        }
        let comment = d.get("comment").and_then(Value::as_str).unwrap_or("").chars().take(500).collect::<String>();
        let Some(a) = data.alerts.iter_mut().find(|a| a.key == key) else { continue };
        let Some(allowed) = (if review { Some(review_allows(&feed.agent, a.level)) } else { agent_allows(&feed.agent, a.level) }) else { continue };
        let action = if allowed.contains(&action) { action } else { "keep" };
        let untouched = !a.dismissed && !a.hidden && (review || (a.acked_at.is_none() && a.actions.is_empty()));
        a.agent_note = Some(AgentNote { action: action.to_string(), comment: comment.clone(), at: now });
        match action {
            "dismiss" if untouched => {
                a.dismissed = true;
                actions.push((a.key.clone(), "dismiss".to_string(), comment.clone(), None));
            }
            "acknowledge" if untouched && a.level.needs_attention() && a.acked_at.is_none() => {
                a.acked_at = Some(now);
                actions.push((a.key.clone(), "acknowledge".to_string(), comment.clone(), None));
            }
            "snooze" if untouched && a.level.needs_attention() => {
                let minutes = d.get("minutes").and_then(Value::as_i64).unwrap_or(60).clamp(5, 1440);
                let until = now + minutes * 60;
                a.snoozed_until = Some(until);
                actions.push((a.key.clone(), "snooze".to_string(), comment.clone(), Some(until)));
            }
            _ => {}
        }
        changed.push(a.key.clone());
        let later_title = a.title.clone();
        // Earlier problems this alert says are over.
        if feed.agent.resolve_problems {
            let fixed: Vec<String> = d.get("resolves").and_then(Value::as_array).map(|l| l.iter().filter_map(Value::as_str).map(String::from).collect()).unwrap_or_default();
            for old in fixed {
                if !earlier.iter().any(|(k, e)| k == key && *e == old) {
                    continue;
                }
                let Some(e) = data.alerts.iter_mut().find(|x| x.key == old) else { continue };
                if e.dismissed || e.hidden || person_acted(e) {
                    continue;
                }
                let why = format!("Fixed, says the later alert \"{later_title}\": {comment}");
                e.dismissed = true;
                e.agent_note = Some(AgentNote { action: "dismiss".into(), comment: why.clone(), at: now });
                actions.push((e.key.clone(), "dismiss".to_string(), why, None));
                if !changed.contains(&e.key) {
                    changed.push(e.key.clone());
                }
            }
        }
    }
    (changed, actions)
}

/// One feed for `alerts_now`: its colour, counts by state, and its alerts - open ones always, others that came within
/// `hours` - the worst first, then the newest. Hidden alerts are never told; dismissed ones only when asked for.
pub fn alerts_now(feed: &Feed, data: &FeedData, now: i64, hours: f64, states: &[String], limit: usize) -> Value {
    let from = now * 1000 - (hours * 3_600_000.0) as i64;
    let mut counts: BTreeMap<&str, usize> = BTreeMap::new();
    let mut found: Vec<(&Alert, &str)> = Vec::new();
    for a in &data.alerts {
        let state = alert_state(a, now, feed.open_hours);
        if state == "hidden" || (a.at < from && state != "open") {
            continue;
        }
        *counts.entry(state).or_default() += 1;
        if if states.is_empty() { state != "dismissed" } else { states.iter().any(|s| s == state) } {
            found.push((a, state));
        }
    }
    let matched = found.len();
    found.sort_by_key(|(a, state)| (*state != "open", std::cmp::Reverse(a.level), std::cmp::Reverse(a.at)));
    let alerts: Vec<Value> = found
        .into_iter()
        .take(limit)
        .map(|(a, state)| {
            let last = a.actions.first().map(|n| format!("{} by {}{}", n.action, n.by, n.comment.as_ref().map(|c| format!(": {c}")).unwrap_or_default()));
            let agent = a.agent_note.as_ref().map(|n| format!("{} - {}", n.action, n.comment));
            serde_json::json!({ "doc": a.doc, "at": a.at, "title": a.title, "source": a.source, "severity": a.severity, "level": a.level.meaning(), "state": state, "text": a.text.chars().take(300).collect::<String>(), "last": last, "agent": agent })
        })
        .collect();
    let paused = data.paused || !feed.enabled;
    serde_json::json!({ "name": feed.name, "title": feed.shown_title(), "level": data.level(feed, now).meaning(), "paused": paused, "lastPoll": data.last_poll, "error": data.last_error, "counts": counts, "matched": matched, "alerts": alerts })
}

// ─── Storage ────────────────────────────────────────────────────────────────

fn safe(name: &str) -> String {
    name.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect()
}

fn write_json(file: &Path, value: &impl Serialize) -> Result<(), String> {
    if let Some(parent) = file.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let text = serde_json::to_string(value).map_err(|e| e.to_string())?;
    let temp = file.with_extension(format!("tmp-{}", std::process::id()));
    std::fs::write(&temp, text).map_err(|e| format!("Could not write {}: {e}", temp.display()))?;
    std::fs::rename(&temp, file).map_err(|e| {
        let _ = std::fs::remove_file(&temp);
        format!("Could not save {}: {e}", file.display())
    })
}

/// `<data>/monitoring`: alert-feeds.json, alerts/<feed>.json, alerts/html/<feed>/<key>.html.
#[derive(Clone)]
pub struct AlertStore {
    pub root: PathBuf,
    /// Where alert-feeds.json is kept (`monitor::setup_root`): shared with Fire Code from Fire Open Code.
    pub setup: PathBuf,
}

impl AlertStore {
    pub fn new(root: PathBuf) -> AlertStore {
        let setup = crate::monitor::setup_root(&root);
        AlertStore { root, setup }
    }
    /// With the setup folder named: tests, and anything that must not depend on which app this is.
    pub fn with_setup(root: PathBuf, setup: PathBuf) -> AlertStore {
        AlertStore { root, setup }
    }
    pub fn feeds_file(&self) -> PathBuf {
        self.setup.join("alert-feeds.json")
    }
    pub fn feeds(&self) -> FeedsFile {
        std::fs::read_to_string(self.feeds_file()).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
    }
    pub fn save_feeds(&self, file: &FeedsFile) -> Result<(), String> {
        write_json(&self.feeds_file(), file)
    }
    /// Once, when Fire Open Code first shares Fire Code's setup: feeds and groups only it had join Fire Code's (by name
    /// and id); Fire Code's own are kept as they are.
    pub fn adopt_own_feeds(&self) {
        if self.setup == self.root {
            return;
        }
        let marker = self.root.join("feeds-shared-with-fire-code");
        if marker.exists() {
            return;
        }
        let own: FeedsFile = std::fs::read_to_string(self.root.join("alert-feeds.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
        let mut shared = self.feeds();
        let mut added = false;
        for feed in own.feeds {
            if !shared.feeds.iter().any(|f| f.name == feed.name) {
                shared.feeds.push(feed);
                added = true;
            }
        }
        for group in own.groups {
            if !shared.groups.iter().any(|g| g.id == group.id) {
                shared.groups.push(group);
                added = true;
            }
        }
        if added {
            let _ = self.save_feeds(&shared);
        }
        let _ = std::fs::create_dir_all(&self.root);
        let _ = std::fs::write(&marker, "Fire Open Code reads its alert feeds from Fire Code's monitoring folder.\n");
    }
    fn data_file(&self, feed: &str) -> PathBuf {
        self.root.join("alerts").join(format!("{}.json", safe(feed)))
    }
    pub fn data(&self, feed: &str) -> FeedData {
        std::fs::read_to_string(self.data_file(feed)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
    }
    /// The feed's alerts written, without looking for message files to remove (a folder of tens of thousands is not
    /// listed on every save; `prune_html` runs now and then).
    pub fn write_data(&self, feed: &str, data: &FeedData) -> Result<(), String> {
        write_json(&self.data_file(feed), data)
    }
    pub fn html_file(&self, feed: &str, key: &str) -> PathBuf {
        html_path(&self.root, feed, key)
    }
    pub fn save_html(&self, feed: &str, key: &str, html: &str) {
        let file = self.html_file(feed, key);
        if let Some(parent) = file.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let _ = std::fs::write(file, html);
    }
    /// HTML files whose alert is no longer kept.
    pub fn prune_html(&self, feed: &str, data: &FeedData) {
        let dir = self.root.join("alerts").join("html").join(safe(feed));
        let Ok(entries) = std::fs::read_dir(&dir) else { return };
        let keep: std::collections::HashSet<String> = data.alerts.iter().flat_map(|a| [format!("{}.html", a.key), format!("{}.agent.html", a.key)]).collect();
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if !keep.contains(&name) {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
    /// A feed removed: its alerts and their HTML go with it.
    pub fn forget(&self, feed: &str) {
        let _ = std::fs::remove_file(self.data_file(feed));
        let _ = std::fs::remove_dir_all(self.root.join("alerts").join("html").join(safe(feed)));
    }
}

pub fn html_path(root: &Path, feed: &str, key: &str) -> PathBuf {
    root.join("alerts").join("html").join(safe(feed)).join(format!("{}.html", safe(key)))
}

/// The agent's repair of an alert's HTML, beside the recorded one.
pub fn repaired_path(root: &Path, feed: &str, key: &str) -> PathBuf {
    root.join("alerts").join("html").join(safe(feed)).join(format!("{}.agent.html", safe(key)))
}

const MARKUP_WORDS: &[&str] = &[
    "lt", "gt", "amp", "nbsp", "quot", "apos", "td", "tr", "th", "table", "tbody", "thead", "span", "div", "br", "style", "color", "bgcolor", "font", "li",
    "ul", "ol", "strong", "em", "class", "href", "html", "body", "head", "pre", "code", "background", "background-color", "width", "border", "align",
];

/// Words and numbers of the recorded alert that the repair no longer has (at most twelve): a repair changes form, never
/// content, and the model's word for that is not taken - this is checked.
pub fn words_missing(recorded: &str, repaired: &str) -> Vec<String> {
    let words = |html: &str| -> Vec<String> {
        html_text(html)
            .split(|c: char| !(c.is_alphanumeric() || c == '.' || c == ',' || c == '-' || c == '_'))
            .map(|w| w.trim_matches(|c: char| c == '.' || c == ',' || c == '-').to_lowercase())
            .filter(|w| w.chars().count() >= 2 || w.chars().any(|c| c.is_ascii_digit()))
            // Markup that showed as text in a double-escaped alert, which a repair rightly turns back into markup.
            .filter(|w| !MARKUP_WORDS.contains(&w.as_str()))
            .collect()
    };
    let have: std::collections::HashSet<String> = words(repaired).into_iter().collect();
    let mut missing: Vec<String> = Vec::new();
    for w in words(recorded) {
        if !have.contains(&w) && !missing.contains(&w) {
            missing.push(w);
            if missing.len() == 12 {
                break;
            }
        }
    }
    missing
}

/// The page shown around an alert's own HTML: a light frame that reads well, the alert's HTML inside unchanged.
/// Served with `ALERT_POLICY`: no script runs and nothing is fetched (images must be inline `data:`).
pub fn alert_page(html: &str, dark: bool, accent: Option<&str>) -> String {
    let accent = accent.filter(|a| a.len() == 6 && a.chars().all(|c| c.is_ascii_hexdigit())).map(|a| format!("#{a}")).unwrap_or_else(|| "#f26b1d".into());
    // The window's own surface and text colours (monitor.css), so the alert sits in Fire Code rather than on a white card.
    let (bg, fg, muted, line, tint, code_bg, scheme) = if dark {
        ("#1d1d20", "#e7e7ea", "#a1a1aa", "rgba(255,255,255,.12)", "rgba(255,255,255,.045)", "rgba(255,255,255,.07)", "dark")
    } else {
        ("#ffffff", "#1f2328", "#5f6368", "rgba(0,0,0,.12)", "rgba(0,0,0,.028)", "rgba(0,0,0,.05)", "light")
    };
    let link = if dark { lighten_for_dark(&accent) } else { accent.clone() };
    // Our own table shading is wrapped in `:where()` - no specificity - so the alert's own colours win wherever they
    // are set: a stylesheet rule like `th { background: green }` lost to it before (reported: a green header row shown
    // with its white bold text on the window's background).
    let body = adapt_colours(html, dark);
    format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"color-scheme\" content=\"{scheme}\"><style>\
         :root{{color-scheme:{scheme};}}\
         html,body{{margin:0;background:{bg};color:{fg};}}\
         body{{font:14px/1.6 'Segoe UI Variable Text','Segoe UI',system-ui,sans-serif;padding:20px 26px 32px;overflow-wrap:anywhere;overflow-x:auto;-webkit-font-smoothing:antialiased;}}\
         td,th{{overflow-wrap:normal;}}\
         body>:first-child{{margin-top:0;}}\
         h1,h2,h3,h4{{line-height:1.3;margin:1.2em 0 .5em;font-weight:650;}}h1{{font-size:1.45em;}}h2{{font-size:1.25em;}}h3{{font-size:1.1em;}}\
         p{{margin:.55em 0;}}a{{color:{link};text-decoration:none;border-bottom:1px solid color-mix(in srgb,{link} 40%,transparent);}}\
         ul,ol{{padding-left:1.4em;}}li{{margin:.2em 0;}}\
         table{{border-collapse:separate;border-spacing:0;margin:.8em 0;border:1px solid {line};border-radius:8px;font-size:13px;font-variant-numeric:tabular-nums;}}\
         table table{{margin:0;border-radius:4px;}}td>:first-child,th>:first-child{{margin-top:0;}}td>:last-child,th>:last-child{{margin-bottom:0;}}\
         th,td{{padding:6px 10px;border-bottom:1px solid {line};text-align:left;vertical-align:top;}}\
         tr:last-child>td{{border-bottom:0;}}th{{font-weight:600;}}\
         :where(tr:not([bgcolor]):not([style*=\"background\" i])>th:not([bgcolor]):not([style*=\"background\" i])){{background:{tint};}}\
         :where(tbody tr:nth-child(even):not([bgcolor]):not([style*=\"background\" i])){{background:{tint};}}\
         caption{{caption-side:top;text-align:left;font-weight:600;padding:0 0 6px;}}\
         pre,code{{font-family:'Cascadia Mono',Consolas,monospace;font-size:12.5px;}}\
         code{{background:{code_bg};padding:1px 5px;border-radius:4px;}}\
         pre{{background:{code_bg};padding:10px 12px;border-radius:8px;white-space:pre-wrap;}}pre code{{background:none;padding:0;}}\
         blockquote{{margin:.8em 0;padding:.2em 0 .2em 12px;border-left:3px solid {accent};color:{muted};}}\
         hr{{border:0;border-top:1px solid {line};margin:1.2em 0;}}img{{max-width:100%;height:auto;border-radius:6px;}}\
         small,.muted{{color:{muted};}}\
         </style></head><body>{body}</body></html>"
    )
}

// ─── An alert's own colours, kept readable in the window's mode ────────────
//
// Alerts are written by another process, often for a white mail client: `<span style="color:#333">` is invisible on
// Fire Code's dark surface, and a dark-themed one is unreadable in light mode. The author's colours are kept - a red
// stays red - and only their lightness is moved when it would not read: dark text and light backgrounds in dark mode,
// near-white text and near-black backgrounds in light mode. Where a style sets its own background and that background
// is left alone, its text colour is left alone too: the author chose that pair (a white label on a red badge).

/// A CSS colour as sRGB 0-1 and alpha: `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`/`rgba()` and the common names.
pub fn parse_colour(text: &str) -> Option<(f32, f32, f32, f32)> {
    let t = text.trim().to_ascii_lowercase();
    if let Some(hex) = t.strip_prefix('#') {
        let n = |s: &str| u8::from_str_radix(s, 16).ok().map(|v| v as f32 / 255.0);
        return match hex.len() {
            3 | 4 => {
                let d: Vec<f32> = hex.chars().map(|c| n(&format!("{c}{c}"))).collect::<Option<_>>()?;
                Some((d[0], d[1], d[2], *d.get(3).unwrap_or(&1.0)))
            }
            6 | 8 => Some((n(&hex[0..2])?, n(&hex[2..4])?, n(&hex[4..6])?, if hex.len() == 8 { n(&hex[6..8])? } else { 1.0 })),
            _ => None,
        };
    }
    if t.starts_with("rgb") {
        let inner = t.split_once('(')?.1.trim_end_matches(')');
        let parts: Vec<&str> = inner.split(|c| c == ',' || c == '/' || c == ' ').filter(|s| !s.is_empty()).collect();
        if parts.len() < 3 {
            return None;
        }
        let channel = |s: &str| -> Option<f32> { if let Some(p) = s.strip_suffix('%') { p.parse::<f32>().ok().map(|v| v / 100.0) } else { s.parse::<f32>().ok().map(|v| v / 255.0) } };
        let alpha = parts.get(3).and_then(|s| if let Some(p) = s.strip_suffix('%') { p.parse::<f32>().ok().map(|v| v / 100.0) } else { s.parse::<f32>().ok() }).unwrap_or(1.0);
        return Some((channel(parts[0])?.clamp(0.0, 1.0), channel(parts[1])?.clamp(0.0, 1.0), channel(parts[2])?.clamp(0.0, 1.0), alpha));
    }
    let hex = match t.as_str() {
        "black" => "000000", "white" => "ffffff", "red" => "ff0000", "green" => "008000", "blue" => "0000ff", "yellow" => "ffff00",
        "orange" => "ffa500", "gray" | "grey" => "808080", "silver" => "c0c0c0", "maroon" => "800000", "navy" => "000080",
        "purple" => "800080", "teal" => "008080", "olive" => "808000", "lime" => "00ff00", "aqua" | "cyan" => "00ffff",
        "fuchsia" | "magenta" => "ff00ff", "darkred" => "8b0000", "darkgreen" => "006400", "darkblue" => "00008b",
        "darkgray" | "darkgrey" => "a9a9a9", "lightgray" | "lightgrey" => "d3d3d3", "gainsboro" => "dcdcdc", "whitesmoke" => "f5f5f5",
        "dimgray" | "dimgrey" => "696969", "crimson" => "dc143c", "firebrick" => "b22222", "gold" => "ffd700", "goldenrod" => "daa520",
        "darkorange" => "ff8c00", "orangered" => "ff4500", "tomato" => "ff6347", "seagreen" => "2e8b57", "forestgreen" => "228b22",
        "steelblue" => "4682b4", "royalblue" => "4169e1", "slategray" | "slategrey" => "708090", "lightyellow" => "ffffe0",
        "lightgreen" => "90ee90", "lightblue" => "add8e6", "pink" => "ffc0cb", "brown" => "a52a2a", "beige" => "f5f5dc",
        "ivory" => "fffff0", "darkslategray" | "darkslategrey" => "2f4f4f", "midnightblue" => "191970", "indigo" => "4b0082",
        "lightcoral" => "f08080", "salmon" => "fa8072", "khaki" => "f0e68c", "lavender" => "e6e6fa", "honeydew" => "f0fff0",
        "mistyrose" => "ffe4e1", "aliceblue" => "f0f8ff", "linen" => "faf0e6", "snow" => "fffafa", "mintcream" => "f5fffa",
        _ => return None,
    };
    parse_colour(&format!("#{hex}"))
}

fn luminance(r: f32, g: f32, b: f32) -> f32 {
    let lin = |c: f32| if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) };
    0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

fn to_hsl(r: f32, g: f32, b: f32) -> (f32, f32, f32) {
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let l = (max + min) / 2.0;
    if (max - min).abs() < 1e-6 {
        return (0.0, 0.0, l);
    }
    let d = max - min;
    let s = if l > 0.5 { d / (2.0 - max - min) } else { d / (max + min) };
    let h = if max == r { ((g - b) / d).rem_euclid(6.0) } else if max == g { (b - r) / d + 2.0 } else { (r - g) / d + 4.0 };
    (h * 60.0, s, l)
}

fn from_hsl(h: f32, s: f32, l: f32) -> (f32, f32, f32) {
    let c = (1.0 - (2.0 * l - 1.0).abs()) * s;
    let x = c * (1.0 - ((h / 60.0).rem_euclid(2.0) - 1.0).abs());
    let m = l - c / 2.0;
    let (r, g, b) = match (h / 60.0) as i32 {
        0 => (c, x, 0.0),
        1 => (x, c, 0.0),
        2 => (0.0, c, x),
        3 => (0.0, x, c),
        4 => (x, 0.0, c),
        _ => (c, 0.0, x),
    };
    (r + m, g + m, b + m)
}

fn css(r: f32, g: f32, b: f32, a: f32) -> String {
    let v = |c: f32| (c.clamp(0.0, 1.0) * 255.0).round() as u8;
    if a < 0.999 {
        format!("rgba({},{},{},{:.2})", v(r), v(g), v(b), a)
    } else {
        format!("#{:02x}{:02x}{:02x}", v(r), v(g), v(b))
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Role {
    Text,
    Background,
}

/// The colour to use instead, when the author's would not read in this mode; None keeps it.
fn adapt_colour(value: &str, role: Role, dark: bool) -> Option<String> {
    let (r, g, b, a) = parse_colour(value)?;
    if a < 0.05 {
        return None;
    }
    let lum = luminance(r, g, b);
    let (h, s, l) = to_hsl(r, g, b);
    let new_l = match (role, dark) {
        (Role::Text, true) if lum < 0.4 => (1.0 - l).clamp(0.68, 0.9),
        (Role::Background, true) if lum > 0.3 => (1.0 - l).clamp(0.1, 0.24),
        (Role::Text, false) if lum > 0.72 => (1.0 - l).clamp(0.12, 0.38),
        (Role::Background, false) if lum < 0.06 => (1.0 - l).clamp(0.9, 0.97),
        _ => return None,
    };
    // Greys stay grey; a colour keeps its hue and a little less saturation once dark, so a tint does not glare.
    let s = if role == Role::Background && dark { s * 0.6 } else { s };
    let (r, g, b) = from_hsl(h, s, new_l);
    Some(css(r, g, b, a))
}

fn lighten_for_dark(hex: &str) -> String {
    adapt_colour(hex, Role::Text, true).unwrap_or_else(|| hex.to_string())
}

/// A background that marks something - a red cell, a yellow line, a green badge - rather than paper: coloured, not
/// grey or white. Kept as the author wrote it in either mode (asked for: cell highlights shown properly), with a text
/// colour that reads on it; paper is what moves with the mode.
fn is_highlight(value: &str) -> bool {
    match parse_colour(value) {
        Some((r, g, b, a)) if a >= 0.05 => {
            let (_, s, l) = to_hsl(r, g, b);
            s >= 0.25 && (0.12..=0.94).contains(&l)
        }
        _ => false,
    }
}

/// Text that reads on a highlight the author did not give a text colour.
fn text_on(value: &str) -> &'static str {
    match parse_colour(value) {
        Some((r, g, b, _)) if luminance(r, g, b) > 0.3 => "#16181d",
        _ => "#ffffff",
    }
}

/// One declaration block (`color: #333; background: #fff`), its colours adapted. `marks`: the block belongs to
/// something that highlights (a cell, a row, a span) rather than to the page, so a coloured background stays.
/// `within`: inside an element whose background the author set and that is kept, so their text colours stay.
/// Returns the block and whether it keeps a background of the author's.
fn adapt_block(block: &str, dark: bool, marks: bool, within: bool) -> (String, bool) {
    static TOKEN: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    let token = TOKEN.get_or_init(|| regex::Regex::new(r"(?i)#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|\b[a-z]+\b").expect("colour pattern"));
    let decls: Vec<&str> = block.split(';').collect();
    let role_of = |prop: &str| {
        let p = prop.trim().to_ascii_lowercase();
        if p.starts_with("background") {
            Some(Role::Background)
        } else if p == "color" || (p.starts_with("border") && (p.ends_with("color") || !p.contains('-') || p.matches('-').count() == 1)) {
            Some(Role::Text)
        } else {
            None
        }
    };
    let highlight_in = |value: &str| -> Option<String> { if marks { token.find_iter(value).map(|m| m.as_str().to_string()).find(|c| is_highlight(c)) } else { None } };
    let rewrite = |value: &str, role: Role| -> (String, bool) {
        if role == Role::Background && highlight_in(value).is_some() {
            return (value.to_string(), false);
        }
        let mut changed = false;
        let out = token.replace_all(value, |c: &regex::Captures| match adapt_colour(&c[0], role, dark) {
            Some(v) => {
                changed = true;
                v
            }
            None => c[0].to_string(),
        });
        (out.into_owned(), changed)
    };
    // A background the author set and that stays: their text colour beside it stays too.
    let kept_background = decls.iter().any(|d| {
        d.split_once(':').map(|(p, v)| role_of(p) == Some(Role::Background) && token.find_iter(v).any(|m| parse_colour(m.as_str()).is_some()) && !rewrite(v, Role::Background).1).unwrap_or(false)
    });
    let has_text_colour = decls.iter().any(|d| d.split_once(':').map(|(p, _)| p.trim().eq_ignore_ascii_case("color")).unwrap_or(false));
    let highlight = decls.iter().find_map(|d| d.split_once(':').filter(|(p, _)| role_of(p) == Some(Role::Background)).and_then(|(_, v)| highlight_in(v)));
    let mut out = decls
        .iter()
        .map(|d| match d.split_once(':') {
            Some((p, v)) => match role_of(p) {
                Some(Role::Text) if kept_background || within => d.to_string(),
                Some(role) => format!("{p}:{}", rewrite(v, role).0),
                None => d.to_string(),
            },
            None => d.to_string(),
        })
        .collect::<Vec<_>>()
        .join(";");
    // A highlight with no text colour of its own: one that reads on it, whatever the window's text colour is.
    if let (Some(h), false) = (highlight, has_text_colour) {
        let trimmed = out.trim_end();
        let sep = if trimmed.is_empty() || trimmed.ends_with(';') { "" } else { ";" };
        out = format!("{trimmed}{sep}color:{}", text_on(&h));
    }
    (out, kept_background)
}

/// Elements whose background marks something rather than being the page.
fn marks(tag: &str) -> bool {
    matches!(
        tag.to_ascii_lowercase().as_str(),
        "td" | "th" | "tr" | "thead" | "tbody" | "tfoot" | "span" | "mark" | "font" | "b" | "strong" | "i" | "em" | "u" | "li" | "a" | "code" | "label" | "small" | "big" | "sup" | "sub" | "abbr" | "s" | "del" | "ins" | "kbd" | "caption"
    )
}

/// One start tag, its `style` and its `bgcolor` / `color` attributes adapted together, so a cell's kept highlight
/// keeps its text colour beside it and gets one when it has none.
fn adapt_tag(tag: &str, name: &str, dark: bool, within: bool) -> (String, bool) {
    static PATTERNS: std::sync::OnceLock<[regex::Regex; 2]> = std::sync::OnceLock::new();
    let [style_attr, attr] = PATTERNS.get_or_init(|| {
        [
            regex::Regex::new(r#"(?i)(\sstyle\s*=\s*)("([^"]*)"|'([^']*)')"#).expect("style attribute"),
            regex::Regex::new(r#"(?i)(\s)(bgcolor|color)(\s*=\s*)("([^"]*)"|'([^']*)'|([#\w]+))"#).expect("colour attribute"),
        ]
    });
    let marking = marks(name);
    let value_of = |c: &regex::Captures| c.get(5).or(c.get(6)).or(c.get(7)).map(|m| m.as_str().to_string()).unwrap_or_default();
    let bgcolor = attr.captures_iter(tag).find(|c| c[2].eq_ignore_ascii_case("bgcolor")).map(|c| value_of(&c));
    let kept_bgcolor = bgcolor.as_deref().filter(|v| marking && is_highlight(v)).map(str::to_string);
    let has_color_attr = attr.captures_iter(tag).any(|c| c[2].eq_ignore_ascii_case("color"));
    let out = attr.replace_all(tag, |c: &regex::Captures| {
        let value = value_of(c);
        let is_bg = c[2].eq_ignore_ascii_case("bgcolor");
        if kept_bgcolor.is_some() || (!is_bg && within) {
            return c[0].to_string();
        }
        match adapt_colour(&value, if is_bg { Role::Background } else { Role::Text }, dark) {
            Some(v) => format!("{}{}{}\"{v}\"", &c[1], &c[2], &c[3]),
            None => c[0].to_string(),
        }
    });
    let mut had_style = false;
    let mut kept = kept_bgcolor.is_some();
    let out = style_attr.replace_all(&out, |c: &regex::Captures| {
        had_style = true;
        let (quote, inner) = if let Some(m) = c.get(3) { ('"', m.as_str()) } else { ('\'', c.get(4).map(|m| m.as_str()).unwrap_or("")) };
        let (mut block, kept_here) = adapt_block(inner, dark, marking, within || kept_bgcolor.is_some());
        kept |= kept_here;
        if let Some(bg) = kept_bgcolor.as_deref().filter(|_| !has_color_attr && !inner.to_ascii_lowercase().split(';').any(|d| d.split_once(':').map(|(p, _)| p.trim() == "color").unwrap_or(false))) {
            if !block.to_ascii_lowercase().contains("color:") || block.to_ascii_lowercase().split(';').all(|d| d.split_once(':').map(|(p, _)| p.trim() != "color").unwrap_or(true)) {
                let sep = if block.trim().is_empty() || block.trim_end().ends_with(';') { "" } else { ";" };
                block = format!("{}{sep}color:{}", block.trim_end(), text_on(bg));
            }
        }
        format!("{}{quote}{block}{quote}", &c[1])
    });
    let mut out = out.into_owned();
    // A kept bgcolor and no style attribute: the text colour goes in one.
    if let (Some(bg), false, false) = (kept_bgcolor.as_deref(), had_style, has_color_attr) {
        let at = if out.ends_with("/>") { out.len() - 2 } else { out.len() - 1 };
        out.insert_str(at, &format!(" style=\"color:{}\"", text_on(bg)));
    }
    (out, kept)
}

/// Whether a stylesheet rule paints the page (paper) rather than something marked: judged by the element each selector
/// styles - its last part - so `table.a th` is a header cell, not the table. Paper only when every selector is.
fn selector_is_paper(selector: &str) -> bool {
    selector.split(',').all(|one| {
        let subject = one.trim().rsplit(|c: char| c.is_whitespace() || c == '>' || c == '+' || c == '~').find(|part| !part.is_empty()).unwrap_or("");
        let element = subject.split(|c: char| c == '.' || c == '#' || c == ':' || c == '[').next().unwrap_or("").to_ascii_lowercase();
        matches!(element.as_str(), "html" | "body" | "table" | "div" | "section" | "center" | "main" | "article" | "*") || subject.starts_with(':')
    })
}

/// The alert's HTML with its colours kept readable in this mode: `style` attributes, `<style>` blocks, and the old
/// `bgcolor` / `color` attributes. Highlights - coloured backgrounds on cells, rows and inline text - are kept as
/// written; paper and text move with the mode. Everything else is untouched.
pub fn adapt_colours(html: &str, dark: bool) -> String {
    static PATTERNS: std::sync::OnceLock<[regex::Regex; 3]> = std::sync::OnceLock::new();
    let [tag, style_el, rule] = PATTERNS.get_or_init(|| {
        [
            regex::Regex::new(r#"<(/?)([a-zA-Z][\w-]*)(?:[^>"']|"[^"]*"|'[^']*')*>"#).expect("tag"),
            regex::Regex::new(r"(?is)(<style[^>]*>)(.*?)(</style>)").expect("style element"),
            regex::Regex::new(r"([^{}]*)\{([^{}]*)\}").expect("css rule"),
        ]
    });
    // Rules first, on their own: a <style> block's text is not tags.
    let out = style_el.replace_all(html, |c: &regex::Captures| {
        let inner = rule.replace_all(&c[2], |r: &regex::Captures| {
            let selector = &r[1];
            format!("{selector}{{{}}}", adapt_block(&r[2], dark, !selector_is_paper(selector), false).0)
        });
        format!("{}{}{}", &c[1], inner, &c[3])
    });
    // Then every start tag outside <style>, attributes and inline style together.
    let mut result = String::with_capacity(out.len());
    let mut last = 0;
    let lower = out.to_ascii_lowercase();
    // The open elements, and whether each keeps a background of the author's: text inside one keeps its colours (white
    // <font> in a navy header row reads on the row, not on the window).
    let mut open: Vec<(String, bool)> = Vec::new();
    for c in tag.captures_iter(&out) {
        let m = c.get(0).expect("whole tag");
        if m.start() < last {
            continue;
        }
        result.push_str(&out[last..m.start()]);
        last = m.end();
        let name = c[2].to_ascii_lowercase();
        if &c[1] == "/" {
            if let Some(at) = open.iter().rposition(|(n, _)| *n == name) {
                open.truncate(at);
            }
            result.push_str(m.as_str());
            continue;
        }
        let within = open.iter().any(|(_, kept)| *kept);
        let (adapted, kept) = adapt_tag(m.as_str(), &name, dark, within);
        result.push_str(&adapted);
        let void = matches!(name.as_str(), "br" | "hr" | "img" | "input" | "meta" | "link" | "col" | "wbr" | "area" | "base" | "source") || m.as_str().ends_with("/>");
        if !void {
            // An implied end: a new cell or row closes the last one, as the parser does.
            if matches!(name.as_str(), "td" | "th") {
                if let Some(at) = open.iter().rposition(|(n, _)| n == "td" || n == "th" || n == "tr" || n == "table") {
                    if open[at].0 == "td" || open[at].0 == "th" {
                        open.truncate(at);
                    }
                }
            } else if name == "tr" {
                if let Some(at) = open.iter().rposition(|(n, _)| n == "tr" || n == "table") {
                    if open[at].0 == "tr" {
                        open.truncate(at);
                    }
                }
            }
            open.push((name.clone(), kept));
        }
        // Skip a <style> element's body: its rules were adapted above.
        if name == "style" {
            if let Some(close) = lower[last..].find("</style") {
                result.push_str(&out[last..last + close]);
                last += close;
            }
        }
    }
    result.push_str(&out[last..]);
    result
}

/// What an alert's HTML may do in its frame: inline styles and `data:` pictures; no script, no fetching, no forms.
pub const ALERT_POLICY: &str = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; sandbox";

/// A skill name for alerts like this one: `alert-<source or feed>`, as a skill's name is written.
pub fn skill_name_for(feed: &Feed, alert: &Alert) -> String {
    let base = if alert.source.trim().is_empty() { feed.name.clone() } else { alert.source.clone() };
    let slug: String = base.to_ascii_lowercase().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    let slug = slug.split('-').filter(|p| !p.is_empty()).collect::<Vec<_>>().join("-");
    format!("alert-{}", if slug.is_empty() { "feed".into() } else { slug.chars().take(50).collect::<String>() })
}

#[cfg(test)]
mod tests {
    /// Core's `NORMALISE_CASES` (alertIdentity.test.ts), case for case - that test reads this file to keep them equal.
    const NORMALISE_CASES: &[(&str, &str)] = &[
        ("Disk 91% full on db1 at 03:14", "disk <n>% full on db1 at <time>"),
        ("Disk 95% full on db1 at 04:02", "disk <n>% full on db1 at <time>"),
        ("Job PAY_LOAD failed (run 48213)", "job pay_load failed (run <n>)"),
        ("Request 3f2a9c1e-77b0-4c1a-9e2d-0a1b2c3d4e5f timed out after 30.5 s", "request <id> timed out after <n> s"),
        ("Backup finished 2026-12-19T02:00:00Z", "backup finished <time>"),
        ("Report for 19/12/2026 is late", "report for <date> is late"),
        ("Commit a1b2c3d4e5 broke the build", "commit <id> broke the build"),
        ("  Queue   v2  depth 1,204 ", "queue v2 depth <n>"),
    ];

    #[test]
    fn a_failed_autosys_job_is_looked_up_and_cleared_once_it_recovers() {
        let mk = |key: &str| Alert { key: key.into(), title: key.into(), level: Level::Red, at: 1000 * 1000, first_seen: 1000, ..Default::default() };
        let mut data = FeedData { alerts: vec![mk("a"), mk("b"), mk("c")], ..Default::default() };
        assert!(job_check_due(&data.alerts[0], 900, 1010));
        assert!(!job_check_due(&data.alerts[0], 1005, 1010), "older than the agent");
        assert!(!job_check_due(&Alert { level: Level::Green, ..mk("x") }, 0, 1010));
        assert!(!job_check_due(&mk("x"), 0, 1000 + 4 * 86_400));
        data.alerts[2].acked_at = Some(1005); // a person has it
        let results = vec![
            serde_json::json!({ "key": "a", "jobs": ["LOAD_A"], "seen": { "LOAD_A": "FAILURE|1" }, "state": "LOAD_A: FAILURE", "over": false }),
            serde_json::json!({ "key": "b", "jobs": [], "seen": {}, "state": "", "over": false }),
            serde_json::json!({ "key": "c", "jobs": ["LOAD_C"], "seen": {}, "state": "LOAD_C: SUCCESS", "over": true, "comment": "ran" }),
        ];
        let (changed, actions) = apply_job_checks(&mut data, &results, 1010);
        assert_eq!((changed.len(), actions.len()), (3, 0));
        assert!(!data.alerts[2].dismissed, "a person's alert is left alone");
        assert!(!job_check_due(&data.alerts[0], 0, 1200) && job_check_due(&data.alerts[0], 0, 1310));
        assert!(!job_check_due(&data.alerts[1], 0, 90_000), "not an AutoSys job: never asked again");
        let over = vec![serde_json::json!({ "key": "a", "jobs": ["LOAD_A"], "seen": {}, "state": "LOAD_A: SUCCESS", "over": true, "comment": "It ran." })];
        let (_, actions) = apply_job_checks(&mut data, &over, 1400);
        assert_eq!(actions, vec![("a".to_string(), "dismiss".to_string(), "It ran.".to_string(), None)]);
        assert!(data.alerts[0].dismissed && data.alerts[0].agent_note.as_ref().unwrap().comment == "It ran.");
        // Feeds saved before this have it on.
        assert!(serde_json::from_str::<FeedAgent>(r#"{"enabled":true}"#).unwrap().check_jobs);
    }

    #[test]
    fn alerts_now_lists_open_ones_whatever_their_age_worst_first_and_never_hidden_ones() {
        let mk = |key: &str, level: Level, at: i64| Alert { key: key.into(), doc: key.into(), title: key.into(), level, at: at * 1000, ..Default::default() };
        let now = 1_000_000;
        let mut data = FeedData { alerts: vec![mk("ok", Level::Green, now - 60), mk("amber", Level::Amber, now - 60), mk("oldred", Level::Red, now - 90_000), mk("gone", Level::Red, now - 60), mk("hid", Level::Red, now - 60), mk("oldok", Level::Green, now - 90_000)], ..Default::default() };
        data.alerts[3].dismissed = true;
        data.alerts[4].hidden = true;
        let feed = Feed { open_hours: 0, ..Default::default() };
        let got = alerts_now(&feed, &data, now, 24.0, &[], 50);
        let names: Vec<&str> = got["alerts"].as_array().unwrap().iter().map(|a| a["title"].as_str().unwrap()).collect();
        assert_eq!(names, ["oldred", "amber", "ok"]);
        assert_eq!(got["counts"]["dismissed"], 1);
        let only = alerts_now(&feed, &data, now, 24.0, &["dismissed".to_string()], 50);
        assert_eq!(only["alerts"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn the_same_alert_is_decided_as_core_decides_it() {
        for (title, expected) in NORMALISE_CASES {
            assert_eq!(super::normalise_title(title), *expected, "{title}");
        }
        assert_ne!(super::normalise_title("Disk full on db1"), super::normalise_title("Disk full on db2"));
        let mut a = super::Alert { title: "Disk 91% full on db1".into(), source: "Host-A".into(), ..Default::default() };
        let mut b = super::Alert { title: "Disk 97% full on db1".into(), source: "host-a".into(), ..Default::default() };
        assert_eq!(super::signature(&a), super::signature(&b));
        assert_eq!(super::signature(&a), "t:host-a|disk <n>% full on db1");
        a.same_key = Some("RULE-7".into());
        b.same_key = Some("rule-7".into());
        b.title = "Something else entirely".into();
        assert_eq!(super::signature(&a), "k:rule-7");
        assert_eq!(super::signature(&a), super::signature(&b));
    }

    use super::*;
    use serde_json::json;

    fn feed() -> Feed {
        Feed { name: "ops".into(), store_id: "os".into(), index: "alerts-*".into(), ..Default::default() }
    }

    #[test]
    fn severities_take_the_usual_words_and_the_feeds_own() {
        let mut f = feed();
        assert_eq!(f.level_of("CRITICAL"), Level::Red);
        assert_eq!(f.level_of("Warning"), Level::Amber);
        assert_eq!(f.level_of("info"), Level::Blue);
        assert_eq!(f.level_of("resolved"), Level::Green);
        assert_eq!(f.level_of("sev9"), Level::Purple);
        f.severity_map.insert("sev9".into(), Level::Red);
        assert_eq!(f.level_of("SEV9"), Level::Red);
    }

    #[test]
    fn a_poll_adds_only_what_is_new_and_keeps_what_the_user_did() {
        let f = feed();
        let mut data = FeedData::default();
        let first = vec![json!({"id": "a", "at": 1_000_000, "severity": "critical", "title": "Disk", "source": "db1", "html": "<p>Disk <b>full</b></p>"})];
        let added = merge(&f, &mut data, &first, 2000);
        assert_eq!(added.len(), 1);
        assert_eq!(data.alerts[0].text, "Disk full");
        assert_eq!(data.cursor, Some(1_000_000));
        data.alerts[0].acked_at = Some(5);
        let again = vec![first[0].clone(), json!({"id": "b", "at": 1_000_500, "severity": "warning", "source": "db2"})];
        let added = merge(&f, &mut data, &again, 2000);
        assert_eq!(added.len(), 1);
        assert_eq!(data.alerts.len(), 2);
        assert_eq!(data.alerts.iter().find(|a| a.doc == "a").unwrap().acked_at, Some(5));
        assert_eq!(data.cursor, Some(1_000_500));
    }

    #[test]
    fn a_later_success_does_not_stand_for_the_warnings_still_open() {
        let now = 1_000_000;
        let feed = Feed { open_hours: 24, ..Default::default() };
        let alert = |key: &str, level: Level, ago: i64| Alert { key: key.into(), level, at: (now - ago) * 1000, ..Default::default() };
        let mut data = FeedData { last_poll: Some(now), alerts: vec![alert("ok", Level::Green, 10), alert("w2", Level::Amber, 60), alert("w1", Level::Amber, 120)], ..Default::default() };
        assert_eq!(data.level(&feed, now), Level::Amber);
        assert_eq!(data.worst_open(&feed, now).map(|a| a.key.as_str()), Some("w2"));
        assert_eq!(data.newest_shown().map(|a| a.key.as_str()), Some("ok"));
        // Nothing open: no alert stands for the colour, and a dismissed one is not the newest shown.
        data.alerts[1].dismissed = true;
        data.alerts[2].acked_at = Some(now);
        assert!(data.worst_open(&feed, now).is_none());
        data.alerts[0].dismissed = true;
        assert_eq!(data.newest_shown().map(|a| a.key.as_str()), Some("w1"));
    }

    #[test]
    fn states_and_levels_count_only_what_is_open() {
        let f = Feed { open_hours: 1, ..feed() };
        let now = 10_000;
        let mut data = FeedData { last_poll: Some(now), ..Default::default() };
        let mk = |key: &str, level: Level, at_secs: i64| Alert { key: key.into(), level, at: at_secs * 1000, ..Default::default() };
        data.alerts = vec![mk("red", Level::Red, now - 60), mk("amber", Level::Amber, now - 60), mk("old", Level::Red, now - 7200)];
        assert_eq!(data.level(&f, now), Level::Red);
        assert_eq!(alert_state(&data.alerts[2], now, f.open_hours), "older");
        data.alerts[0].acked_at = Some(now);
        assert_eq!(data.level(&f, now), Level::Amber);
        data.alerts[1].snoozed_until = Some(now + 60);
        assert_eq!(data.level(&f, now), Level::Green);
        assert_eq!(alert_state(&data.alerts[1], now + 120, f.open_hours), "open");
        let mut hidden = data.alerts[1].clone();
        hidden.hidden = true;
        hidden.acked_at = Some(now);
        assert_eq!(alert_state(&hidden, now + 120, f.open_hours), "hidden");
        data.alerts[0].acked_until = Some(now + 10);
        assert_eq!(alert_state(&data.alerts[0], now + 20, f.open_hours), "open");
        data.last_error = Some("refused".into());
        assert_eq!(data.level(&f, now), Level::Purple);
    }

    #[test]
    fn information_and_all_clear_are_never_waiting_for_anybody() {
        let now = 10_000;
        for level in [Level::Blue, Level::Green, Level::Grey] {
            let a = Alert { key: "k".into(), level, at: now * 1000, ..Default::default() };
            assert_eq!(alert_state(&a, now, 24), "info");
        }
        let problem = Alert { key: "p".into(), level: Level::Purple, at: now * 1000, ..Default::default() };
        assert_eq!(alert_state(&problem, now, 24), "open");
        let mut data = FeedData { last_poll: Some(now), ..Default::default() };
        data.alerts = vec![Alert { key: "i".into(), level: Level::Blue, at: now * 1000, ..Default::default() }];
        assert!(data.level(&feed(), now) < Level::Purple);
    }

    #[test]
    fn a_poll_says_which_alerts_left() {
        let f = feed();
        let mut data = FeedData::default();
        let now = 100 * 86_400;
        let old = (now - (KEEP_DAYS + 1) * 86_400) * 1000;
        merge(&f, &mut data, &[json!({"id": "old", "at": old, "severity": "critical"})], now - (KEEP_DAYS + 2) * 86_400);
        let (added, removed) = merge_counting(&f, &mut data, &[json!({"id": "new", "at": now * 1000, "severity": "critical"})], now);
        assert_eq!(added, vec![alert_key("ops", "new")]);
        assert_eq!(removed, vec![alert_key("ops", "old")]);
        assert_eq!(data.alerts.len(), 1);
    }

    #[test]
    fn an_action_read_twice_is_kept_once_newest_first_and_bounded() {
        let mut a = Alert::default();
        let note = |at: i64, by: &str| ActionNote { action: "dismiss".into(), by: format!("{by} ({by})"), by_id: by.into(), at, ..Default::default() };
        assert!(add_action(&mut a, note(10, "ann")));
        assert!(!add_action(&mut a, note(10, "ann")));
        assert!(add_action(&mut a, note(20, "bob")));
        assert_eq!(a.actions[0].by_id, "bob");
        for i in 0..40 {
            add_action(&mut a, note(100 + i, "carl"));
        }
        assert_eq!(a.actions.len(), ACTIONS_KEPT);
        assert_eq!(a.actions[0].at, 139);
    }

    #[test]
    fn a_colleagues_action_applies_here_only_when_the_feed_says_so_and_agents_only_when_also_ticked() {
        let mut feed = Feed::default();
        let mut alert = Alert { level: Level::Red, ..Default::default() };
        let note = |action: &str, agent: bool, until: Option<i64>| ActionNote { action: action.into(), by: "Ann (ann)".into(), by_id: "ann".into(), at: 100, agent, until, ..Default::default() };
        // Off by default: shown, never applied.
        assert!(!apply_shared_action(&feed, &mut alert, &note("dismiss", false, None), 200));
        assert!(!alert.dismissed);
        feed.shared_actions = true;
        assert!(apply_shared_action(&feed, &mut alert, &note("dismiss", false, None), 200));
        assert!(alert.dismissed);
        // A later restore undoes it.
        assert!(apply_shared_action(&feed, &mut alert, &note("restore", false, None), 200));
        assert!(!alert.dismissed);
        // An agent's decision needs its own tick.
        assert!(!apply_shared_action(&feed, &mut alert, &note("dismiss", true, None), 200));
        feed.shared_agent_actions = true;
        assert!(apply_shared_action(&feed, &mut alert, &note("dismiss", true, None), 200));
        // A snooze that has already ended changes nothing; a running one snoozes; only problems are snoozed.
        let mut other = Alert { level: Level::Amber, ..Default::default() };
        assert!(!apply_shared_action(&feed, &mut other, &note("snooze", false, Some(150)), 200));
        assert!(apply_shared_action(&feed, &mut other, &note("snooze", false, Some(900)), 200));
        assert_eq!(other.snoozed_until, Some(900));
        let mut info = Alert { level: Level::Blue, ..Default::default() };
        assert!(!apply_shared_action(&feed, &mut info, &note("acknowledge", false, None), 200));
    }

    #[test]
    fn the_monitoring_agent_decides_only_for_information_and_all_clear_unless_told_otherwise() {
        let agent = FeedAgent::default();
        assert!(!agent.enabled);
        assert!(agent.levels.iter().all(|l| !l.needs_attention()));
        assert!(agent.prompt_to_send().contains("Dismiss information and success"));
        let blank = FeedAgent { prompt: "  ".into(), ..FeedAgent::default() };
        assert_eq!(blank.prompt_to_send(), DEFAULT_AGENT_PROMPT);
        let mut f = feed();
        f.agent = FeedAgent { enabled: true, levels: vec![], ..FeedAgent::default() };
        assert!(f.problem().unwrap().contains("at least one level"));
        // A feed saved by an older Fire Code - with a vector-store history - still loads; the history is dropped.
        let old: Feed = serde_json::from_value(json!({ "name": "ops", "history": { "enabled": true, "storeId": "q" } })).unwrap();
        assert!(!old.agent.enabled);
    }

    #[test]
    fn the_monitoring_agent_acts_only_on_what_it_was_sent_at_levels_it_may_decide_for() {
        let mut f = feed();
        f.agent = FeedAgent { enabled: true, ..FeedAgent::default() };
        let mut data = FeedData::default();
        let mk = |key: &str, level: Level| Alert { key: key.into(), level, ..Default::default() };
        data.alerts = vec![mk("info", Level::Blue), mk("ok", Level::Green), mk("bad", Level::Red), mk("unsent", Level::Blue), mk("seen", Level::Green)];
        data.alerts[4].actions.push(ActionNote { action: "restore".into(), ..Default::default() });
        let sent: Vec<String> = ["info", "ok", "bad", "seen"].iter().map(|s| s.to_string()).collect();
        let decisions = vec![
            json!({ "key": "info", "action": "dismiss", "comment": "Just information." }),
            json!({ "key": "ok", "action": "keep", "comment": "Worth a look." }),
            json!({ "key": "bad", "action": "dismiss", "comment": "Told to." }),
            json!({ "key": "unsent", "action": "dismiss", "comment": "Not sent." }),
            json!({ "key": "seen", "action": "dismiss", "comment": "A colleague restored it." }),
        ];
        let (changed, actions) = apply_decisions(&f, &mut data, &sent, &[], &decisions, 50);
        // "bad" is a problem outside its levels: it may only be snoozed, so the dismissal is read as keep.
        assert_eq!(changed, vec!["info", "ok", "bad", "seen"]);
        assert_eq!(actions, vec![("info".to_string(), "dismiss".to_string(), "Just information.".to_string(), None)]);
        assert!(data.alerts[0].dismissed);
        assert!(!data.alerts[1].dismissed && data.alerts[1].agent_note.as_ref().unwrap().action == "keep");
        // A failure is never the agent's to dismiss unless its levels say so; an alert it was not sent is untouched.
        assert!(!data.alerts[2].dismissed && data.alerts[2].agent_note.as_ref().unwrap().action == "keep");
        assert!(!data.alerts[3].dismissed && data.alerts[3].agent_note.is_none());
        // Someone already did something with it: the note is kept, the alert is not changed.
        assert!(!data.alerts[4].dismissed && data.alerts[4].agent_note.is_some());
    }

    #[test]
    fn a_recovery_dismisses_the_problem_it_ends_and_a_usual_problem_is_snoozed() {
        let mut f = feed();
        f.agent = FeedAgent { enabled: true, ..FeedAgent::default() };
        let mut data = FeedData::default();
        let mk = |key: &str, level: Level, at: i64, source: &str| Alert { key: key.into(), level, at, source: source.into(), title: key.into(), ..Default::default() };
        data.alerts = vec![mk("ok", Level::Green, 3_600_000, "db1"), mk("full", Level::Red, 1_000_000, "db1"), mk("other", Level::Red, 1_000_000, "db2"), mk("batch", Level::Amber, 3_000_000, "etl")];
        // What may be sent: the earlier problem from the same source only.
        let earlier: Vec<String> = open_earlier(&data.alerts, &data.alerts[0]).iter().map(|a| a.key.clone()).collect();
        assert_eq!(earlier, vec!["full"]);
        assert_eq!(agent_allows(&f.agent, Level::Amber), Some(vec!["snooze", "keep"]));
        assert_eq!(agent_allows(&FeedAgent { snooze_usual: false, ..FeedAgent::default() }, Level::Amber), None);
        let sent: Vec<String> = ["ok", "batch"].iter().map(|s| s.to_string()).collect();
        let pairs = vec![("ok".to_string(), "full".to_string())];
        let decisions = vec![
            json!({ "key": "ok", "action": "dismiss", "comment": "Disk back to normal.", "resolves": ["full", "other"] }),
            json!({ "key": "batch", "action": "snooze", "minutes": 30, "comment": "Usual at 2am." }),
        ];
        let (changed, actions) = apply_decisions(&f, &mut data, &sent, &pairs, &decisions, 1000);
        assert_eq!(changed, vec!["ok", "full", "batch"]);
        assert!(data.alerts[0].dismissed && data.alerts[1].dismissed);
        // Not sent with the recovery: left open.
        assert!(!data.alerts[2].dismissed);
        assert_eq!(data.alerts[3].snoozed_until, Some(1000 + 30 * 60));
        assert_eq!(actions[1].0, "full");
        assert!(actions[1].2.starts_with("Fixed, says the later alert \"ok\""));
        assert_eq!(actions[2], ("batch".to_string(), "snooze".to_string(), "Usual at 2am.".to_string(), Some(2800)));
        // Switched off, a recovery dismisses nothing else.
        let mut g = f.clone();
        g.agent.resolve_problems = false;
        let mut again = FeedData { alerts: vec![mk("ok", Level::Green, 3_600_000, "db1"), mk("full", Level::Red, 1_000_000, "db1")], ..Default::default() };
        apply_decisions(&g, &mut again, &["ok".to_string()], &pairs, &decisions[..1], 1000);
        assert!(!again.alerts[1].dismissed);
    }

    #[test]
    fn a_success_finds_its_own_jobs_failure_among_many_and_across_sources() {
        let mk = |key: &str, title: &str, level: Level, at: i64, source: &str| Alert { key: key.into(), title: title.into(), level, at, source: source.into(), ..Default::default() };
        let mut alerts = vec![mk("ok", "Job LOAD_TRADES_EOD succeeded", Level::Green, 9_000_000, "scheduler")];
        // The job's failure is the oldest of many from one source; its twin came from another source.
        alerts.push(mk("mine", "Job LOAD_TRADES_EOD failed", Level::Red, 1_000_000, "scheduler"));
        alerts.push(mk("elsewhere", "LOAD_TRADES_EOD: exit code 1", Level::Red, 1_100_000, "batch-host"));
        alerts.push(mk("unrelated", "Disk full", Level::Red, 1_200_000, "db1"));
        for i in 0..30 {
            alerts.push(mk(&format!("n{i}"), &format!("Job OTHER_{i:03} failed 2026-12-30T10:00:00"), Level::Red, 2_000_000 + i, "scheduler"));
        }
        let found: Vec<&str> = open_earlier(&alerts, &alerts[0]).iter().map(|a| a.key.as_str()).collect();
        assert_eq!((found[0], found[1], found.len()), ("mine", "elsewhere", 10));
        assert!(!found.contains(&"unrelated"));
        assert_eq!(later_related(&alerts, &alerts[1])[0].key, "ok");
    }

    #[test]
    fn the_agents_own_snooze_does_not_keep_a_success_from_clearing_a_failure() {
        let mut f = feed();
        f.agent = FeedAgent { enabled: true, ..FeedAgent::default() };
        let mk = |key: &str, level: Level| Alert { key: key.into(), level, ..Default::default() };
        let pairs = vec![("ok".to_string(), "bad".to_string())];
        let decision = [json!({ "key": "ok", "action": "dismiss", "comment": "Ran fine.", "resolves": ["bad"] })];
        for (agent, cleared) in [(true, true), (false, false)] {
            let mut bad = mk("bad", Level::Red);
            bad.actions.push(ActionNote { action: "snooze".into(), agent, ..Default::default() });
            let mut data = FeedData { alerts: vec![mk("ok", Level::Green), bad], ..Default::default() };
            apply_decisions(&f, &mut data, &["ok".to_string()], &pairs, &decision, 10);
            assert_eq!(data.alerts[1].dismissed, cleared);
        }
    }

    #[test]
    fn a_check_the_user_asked_for_may_end_a_problem_and_the_facts_say_why_it_was_left() {
        let mut f = feed();
        f.agent = FeedAgent { enabled: true, ..FeedAgent::default() };
        let mk = |key: &str, level: Level, at: i64| Alert { key: key.into(), title: format!("LOAD_TRADES {key}"), level, at, first_seen: 100, ..Default::default() };
        let mut data = FeedData { alerts: vec![mk("bad", Level::Red, 1000)], agent_since: Some(50), ..Default::default() };
        assert!(agent_facts(&f, &data, &data.alerts[0]).iter().any(|x| x.starts_with("No later success")));
        let mut ok = mk("ok", Level::Green, 2000);
        ok.agent_note = Some(AgentNote { action: "keep".into(), comment: "Not sure.".into(), at: 3 });
        data.alerts.push(ok);
        let facts = agent_facts(&f, &data, &data.alerts[0]).join("\n");
        assert!(facts.contains("{{2000}}") && facts.contains("decided \"keep\" for it: Not sure.") && !facts.contains("No later success"), "{facts}");
        let decision = [json!({ "key": "bad", "action": "dismiss", "comment": "The job ran fine since." })];
        let sent = ["bad".to_string()];
        let (_, by_itself) = apply_decisions(&f, &mut data.clone(), &sent, &[], &decision, 10);
        assert!(by_itself.is_empty());
        data.alerts[0].acked_at = Some(5);
        let (changed, actions) = apply_review(&f, &mut data, &sent, &[], &decision, 10);
        assert_eq!((changed.len(), actions.len(), data.alerts[0].dismissed), (1, 1, true));
        // Not where the feed says the agent may not end problems.
        f.agent.resolve_problems = false;
        data.alerts[0].dismissed = false;
        assert!(apply_review(&f, &mut data, &sent, &[], &decision, 10).1.is_empty());
    }

    #[test]
    fn the_skill_is_the_alerts_own_then_its_sources_then_the_feeds() {
        let mut f = feed();
        let mut a = Alert { source: "DB1".into(), ..Default::default() };
        assert_eq!(f.skill_for(&a), None);
        f.skill = Some("ops-alerts".into());
        assert_eq!(f.skill_for(&a).as_deref(), Some("ops-alerts"));
        f.source_skills.insert("db1".into(), "db-alerts".into());
        assert_eq!(f.skill_for(&a).as_deref(), Some("db-alerts"));
        a.skill = Some("this-one".into());
        assert_eq!(f.skill_for(&a).as_deref(), Some("this-one"));
        assert_eq!(skill_name_for(&f, &Alert { source: "Payments API (prod)".into(), ..Default::default() }), "alert-payments-api-prod");
        assert_eq!(skill_name_for(&f, &Alert::default()), "alert-ops");
    }

    #[test]
    fn html_becomes_text_without_scripts_or_styles() {
        assert_eq!(html_text("<style>p{x}</style><p>Job &amp; <i>run</i></p><script>alert(1)</script><br>done"), "Job & run done");
    }

    #[test]
    fn a_feed_names_what_it_is_missing() {
        assert!(feed().problem().is_none());
        assert!(Feed { index: "Alerts".into(), ..feed() }.problem().is_some());
        assert!(Feed { name: "a b".into(), ..feed() }.problem().is_some());
        assert!(Feed { every_secs: 5, ..feed() }.problem().is_some());
    }

    fn colour_in(html: &str, prop: &str) -> (f32, f32, f32, f32) {
        let start = html.find(prop).expect("property") + prop.len();
        let rest = html[start..].trim_start_matches([':', ' ', '"', '=']);
        let end = rest.find([';', '"', '\'', '>']).unwrap_or(rest.len());
        parse_colour(&rest[..end]).expect("a colour")
    }

    #[test]
    fn an_alerts_colours_stay_readable_in_dark_mode_and_keep_their_hue() {
        // Dark grey text written for white mail: lightened, still grey.
        let grey = adapt_colours(r##"<span style="color:#333333">disk</span>"##, true);
        let (r, g, b, _) = colour_in(&grey, "color");
        assert!(luminance(r, g, b) > 0.4 && (r - g).abs() < 0.01, "{grey}");
        // Dark red stays red, only lighter.
        let red = adapt_colours(r#"<span style='color: darkred'>FAILED</span>"#, true);
        let (r, g, b, _) = colour_in(&red, "color");
        assert!(r > 0.8 && g < 0.6 && b < 0.6 && luminance(r, g, b) > 0.25, "{red}");
        // Bright colours that already read on dark are left exactly as written.
        assert_eq!(adapt_colours(r##"<span style="color:#ff9900">x</span>"##, true), r##"<span style="color:#ff9900">x</span>"##);
        // A white page background becomes dark; the old attributes too.
        let page = adapt_colours(r##"<body bgcolor="#ffffff"><font color="black">hi</font></body>"##, true);
        assert!(luminance(colour_in(&page, "bgcolor").0, colour_in(&page, "bgcolor").1, colour_in(&page, "bgcolor").2) < 0.05, "{page}");
        let (r, g, b, _) = colour_in(&page, "<font color");
        assert!(luminance(r, g, b) > 0.4, "{page}");
        // A <style> block is adapted rule by rule.
        let sheet = adapt_colours("<style>.x{color:#222}td{background-color:#fafafa}</style>", true);
        assert!(!sheet.contains("#222") && !sheet.contains("#fafafa"), "{sheet}");
    }

    #[test]
    fn a_badge_the_author_coloured_is_left_alone_and_light_mode_fixes_white_text() {
        let badge = r##"<span style="background:#d32f2f;color:#ffffff;padding:2px">CRITICAL</span>"##;
        assert_eq!(adapt_colours(badge, true), badge);
        assert_eq!(adapt_colours(badge, false), badge);
        let white = adapt_colours(r#"<span style="color:white">from a dark template</span>"#, false);
        let (r, g, b, _) = colour_in(&white, "color");
        assert!(luminance(r, g, b) < 0.2, "{white}");
        // Nothing but colours changes: other declarations, text and attributes are kept byte for byte.
        let plain = r#"<p style="font-weight:bold;margin:0">color: black is fine in prose</p>"#;
        assert_eq!(adapt_colours(plain, true), plain);
    }

    #[test]
    fn the_page_takes_the_mode_and_accent() {
        let dark = alert_page("<p>x</p>", true, Some("2563eb"));
        assert!(dark.contains("color-scheme:dark") && dark.contains("#1d1d20"));
        let light = alert_page("<p>x</p>", false, Some("not-a-colour"));
        assert!(light.contains("color-scheme:light") && light.contains("#f26b1d") && !light.contains("not-a-colour"));
    }

    /// Writes a sample alert in both modes for a look in a browser: `LC_ALERT_PREVIEW=<folder> cargo test -- --ignored preview`.
    #[test]
    fn table_cell_highlights_are_kept_in_both_modes_with_text_that_reads_on_them() {
        for dark in [true, false] {
            // A red cell from the old attribute: kept as written, and given dark-on-light or light-on-dark text.
            let cell = adapt_colours(r##"<table><tr><td bgcolor="#ff0000">FAILED</td><td bgcolor="#ffffff">ok</td></tr></table>"##, dark);
            assert!(cell.contains(r##"<td bgcolor="#ff0000" style="color:#16181d">"##) || cell.contains(r##"<td bgcolor="#ff0000" style="color:#ffffff">"##), "{cell}");
            // White paper is not a highlight: it moves with the mode (dark) or stays (light).
            assert_eq!(cell.contains(r##"bgcolor="#ffffff""##), !dark, "{cell}");
            // A yellow highlight from a style, with no text colour: kept, and dark text added.
            let yellow = adapt_colours(r#"<td style="background-color: #ffff00">late</td>"#, dark);
            assert!(yellow.contains("background-color: #ffff00") && yellow.contains("color:#16181d"), "{yellow}");
            // The author's own text colour beside a highlight is left alone.
            let pair = adapt_colours(r##"<span style="background:#c62828;color:#fff">P1</span>"##, dark);
            assert_eq!(pair, r##"<span style="background:#c62828;color:#fff">P1</span>"##);
            // A highlighted row keeps its colour and its text colour beside it.
            let row = adapt_colours(r##"<tr bgcolor="#c8e6c9" style="font-weight:bold"><td>done</td></tr>"##, dark);
            assert!(row.contains(r##"bgcolor="#c8e6c9""##) && row.contains("font-weight:bold;color:#16181d"), "{row}");
            // A <style> rule for a cell class is a highlight; one for the page is paper.
            let rules = adapt_colours("<style>.bad{background:#ffcdd2} body{background:#ffffff}</style><td class=bad>x</td>", dark);
            assert!(rules.contains(".bad{background:#ffcdd2;color:#16181d}"), "{rules}");
            assert_eq!(rules.contains("body{background:#ffffff}"), !dark, "{rules}");
        }
    }

    #[test]
    fn a_repair_is_checked_for_the_words_of_the_recorded_alert() {
        // Double-escaped markup turned back into a table: the words and numbers are all there, the markup words do not count.
        let recorded = "&lt;table&gt;&lt;tr&gt;&lt;td&gt;GB-001&lt;/td&gt;&lt;td&gt;1,150.00&lt;/td&gt;&lt;/tr&gt;&lt;/table&gt; Payment failed";
        let repaired = "<table><tr><td>GB-001</td><td>1,150.00</td></tr></table><p>Payment failed</p>";
        assert!(words_missing(recorded, repaired).is_empty(), "{:?}", words_missing(recorded, repaired));
        // A value the model dropped or changed is named.
        assert_eq!(words_missing("<p>Account GB-001 short by 1,150.00</p>", "<p>Account GB-001 short</p>"), vec!["by".to_string(), "1,150.00".to_string()]);
    }

    #[test]
    fn text_inside_a_kept_highlight_keeps_the_authors_colour() {
        // White on a navy header row: in light mode white text is otherwise darkened, which here would vanish.
        let header = adapt_colours(r##"<table><tr bgcolor="#1f4e79"><th><font color="#ffffff">Account</font></th></tr><tr><td><font color="#ffffff">x</font></td></tr></table>"##, false);
        assert!(header.contains(r##"<th><font color="#ffffff">Account"##), "{header}");
        // Outside the row, the same white text on the window is darkened as before.
        assert!(!header.contains(r##"<td><font color="#ffffff">x"##), "{header}");
    }

    #[test]
    fn the_pages_own_table_shading_never_covers_an_authors_cell_or_row_colour() {
        let page = alert_page("<table><tr><th>a</th></tr><tr bgcolor=\"#ff0000\"><td>b</td></tr></table>", true, None);
        // Stripes and header shading are only for rows and cells the author left uncoloured.
        assert!(page.contains("tbody tr:nth-child(even):not([bgcolor]):not([style*=\"background\" i])"), "{page}");
        assert!(page.contains(">th:not([bgcolor])"), "{page}");
        assert!(!page.contains(">td{background"), "{page}");
    }

    /// The ways a green header row is written - a stylesheet rule, the head, the row, the cell. Reported: the header
    /// row's white bold text showed, its green background did not (our shading outranked the stylesheet rule).
    const GREEN_HEADERS: &str = r##"<style>table.a th{background-color:#4CAF50;color:white;font-weight:bold}</style><table class="a"><tr><th>Rule</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table><table><thead style="background:#4CAF50;color:#fff;font-weight:bold"><tr><th>Head</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table><table><tr style="background-color:green;color:white;font-weight:bold"><th>Row</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table><table><tr><th style="background:#4CAF50;color:#fff">Cell</th><th style="background:#4CAF50;color:#fff">B</th></tr><tr><td>1</td><td>2</td></tr></table>"##;

    #[test]
    fn a_stylesheet_rule_is_paper_by_what_it_styles() {
        assert!(selector_is_paper("body"));
        assert!(selector_is_paper("table, div.wrap"));
        assert!(selector_is_paper("* "));
        assert!(!selector_is_paper("table.a th"));
        assert!(!selector_is_paper("table > tr.header"));
        assert!(!selector_is_paper(".badge"));
        assert!(!selector_is_paper("body, th"));
    }

    #[test]
    fn a_green_header_row_keeps_its_green_however_it_is_written() {
        for dark in [true, false] {
            let page = alert_page(GREEN_HEADERS, dark, None);
            // The author's colours are all still there, as written.
            assert!(page.contains("table.a th{background-color:#4CAF50;color:white"), "{page}");
            assert!(page.contains("background:#4CAF50;color:#fff;font-weight:bold"), "{page}");
            assert!(page.contains("background-color:green;color:white"), "{page}");
            assert_eq!(page.matches("background:#4CAF50;color:#fff\"").count(), 2, "{page}");
            // And our own shading cannot outrank them: it has no specificity.
            let shading = page.find(">th:not([bgcolor])").unwrap();
            assert!(page[..shading].ends_with(":where(tr:not([bgcolor]):not([style*=\"background\" i])"), "{}", &page[shading - 80..shading + 40]);
            assert!(page.contains(":where(tbody tr:nth-child(even)"));
        }
    }

    #[test]
    #[ignore]
    fn preview_pages() {
        let Ok(dir) = std::env::var("LC_ALERT_PREVIEW") else { return };
        std::fs::write(format!("{dir}/headers-dark.html"), alert_page(GREEN_HEADERS, true, None)).unwrap();
        std::fs::write(format!("{dir}/headers-light.html"), alert_page(GREEN_HEADERS, false, None)).unwrap();
        let sample = r##"<h2>Nightly settlement batch failed</h2><p>Job <b>PAY_SETTLE_EOD</b> ended with <span style="color:#c00000;font-weight:bold">FAILURE</span> on <span style="color:#333">host pay-batch-02</span>. <span style="background:#d32f2f;color:#fff;padding:1px 6px;border-radius:3px">P1</span></p><table><tr><th>Step</th><th>Status</th><th>Duration</th></tr><tr><td>extract</td><td><span style="color:green">OK</span></td><td>4m 12s</td></tr><tr><td>transform</td><td><span style="color:green">OK</span></td><td>11m 03s</td></tr><tr><td>load</td><td><font color="red">FAILED</font></td><td>0m 41s</td></tr></table><table border="1" cellpadding="4"><tr bgcolor="#1f4e79"><th><font color="#ffffff">Account</font></th><th><font color="#ffffff">Expected</font></th><th><font color="#ffffff">Actual</font></th></tr><tr><td>GB-001</td><td>1,200.00</td><td bgcolor="#ffc7ce">1,150.00</td></tr><tr><td>GB-002</td><td>980.50</td><td style="background-color:#c6efce">980.50</td></tr><tr bgcolor="#ffeb9c"><td>GB-003</td><td>15.00</td><td>pending</td></tr></table><blockquote>ORA-00060: deadlock detected while waiting for resource</blockquote><p style="color:#666">Raised by the batch monitor · <a href="https://example.invalid/run/123">run 123</a></p><pre><code>rc=8 step=load rows=1048576</code></pre>"##;
        std::fs::write(format!("{dir}/dark.html"), alert_page(sample, true, Some("f26b1d"))).unwrap();
        std::fs::write(format!("{dir}/light.html"), alert_page(sample, false, Some("f26b1d"))).unwrap();
    }

    fn group(id: &str, parent: Option<&str>) -> Group {
        Group { id: id.into(), name: id.to_uppercase(), parent: parent.map(String::from), ..Group::default() }
    }

    #[test]
    fn groups_sit_inside_groups_as_deep_as_needed_and_never_inside_themselves() {
        // Payments / Nightly / Batch, and Infra at the top.
        let groups = vec![group("pay", None), group("night", Some("pay")), group("batch", Some("night")), group("infra", None)];
        assert_eq!(group_parent(&groups, "batch"), Some("night"));
        assert_eq!(group_parent(&groups, "night"), Some("pay"));
        assert_eq!(group_parent(&groups, "pay"), None);
        // Moves that are fine, and the ones that would make a loop.
        assert_eq!(group_parent_problem(&groups, "infra", "batch"), None);
        assert_eq!(group_parent_problem(&groups, "batch", "infra"), None);
        assert!(group_parent_problem(&groups, "pay", "pay").unwrap().contains("itself"));
        assert!(group_parent_problem(&groups, "pay", "batch").unwrap().contains("BATCH"));
        assert!(group_parent_problem(&groups, "night", "batch").is_some());
        assert!(group_parent_problem(&groups, "pay", "gone").is_some());
        // A parent that is not here, or a loop already in the file (two hands editing), is the top level.
        let odd = vec![group("a", Some("missing")), group("b", Some("c")), group("c", Some("b"))];
        assert_eq!(group_parent(&odd, "a"), None);
        assert_eq!(group_parent(&odd, "b"), None);
        assert_eq!(group_parent(&odd, "c"), None);
    }


    #[test]
    fn a_feed_told_to_notify_about_information_and_all_clear_does() {
        use crate::monitor::{Mode, Settings};
        let settings = Settings::default();
        let now = 1_000_000;
        let alert = |level: Level, hours_old: i64| Alert { level, at: (now - hours_old * 3600) * 1000, ..Alert::default() };
        let from = |notify_from: Level| Feed { notify_from, open_hours: 24, ..Feed::default() };

        let all = from(Level::Green);
        for level in [Level::Green, Level::Blue, Level::Purple, Level::Amber, Level::Red] {
            assert!(tells(&all, &alert(level, 0), now), "{level:?}");
            assert!(settings.mode_from(level, all.notify_from) >= Mode::Silent, "{level:?}");
        }
        let info = from(Level::Blue);
        assert!(tells(&info, &alert(Level::Blue, 0), now));
        assert!(!tells(&info, &alert(Level::Green, 0), now));
        // The default stays about problems only.
        assert!(!tells(&from(Level::Amber), &alert(Level::Blue, 0), now));
        // Old ones arriving late, and dismissed ones, are not announced.
        assert!(!tells(&all, &alert(Level::Blue, 48), now));
        assert!(!tells(&all, &Alert { dismissed: true, ..alert(Level::Blue, 0) }, now));
        assert_eq!(settings.mode_from(Level::Red, Level::Green), settings.red);
        // One setting for every feed.
        assert!(tells(&telling_feed(&from(Level::Red), &Settings { notify_all_alerts: true, ..Settings::default() }), &alert(Level::Green, 0), now));
        assert!(!tells(&telling_feed(&from(Level::Red), &settings), &alert(Level::Green, 0), now));
    }

    #[test]
    fn an_alert_written_late_or_dated_in_the_future_does_not_hide_others() {
        let now = 1_000_000;
        assert_eq!(read_from(None, 24, false, now), (now - 86_400) * 1000);
        assert_eq!(read_from(Some((now - 60) * 1000), 24, false, now), (now - 360) * 1000);
        assert_eq!(read_from(Some((now + 86_400) * 1000), 24, false, now), (now - 300) * 1000);
        // A backlog goes forward, or its first page would be read for ever.
        assert_eq!(read_from(Some((now - 60) * 1000), 24, true, now), (now - 60) * 1000);
    }

    #[test]
    fn alert_feeds_and_groups_are_shared_with_fire_code_and_the_ones_only_fire_open_code_had_join_once() {
        let base = std::env::temp_dir().join(format!("fire-alerts-shared-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let own = base.join("fire-open-code").join("monitoring");
        let shared = base.join("fire-code").join("monitoring");
        let feed = |name: &str, index: &str| Feed { name: name.into(), index: index.into(), ..Feed::default() };
        // Fire Open Code had set one up alone, and one with a name Fire Code also has.
        AlertStore::with_setup(own.clone(), own.clone())
            .save_feeds(&FeedsFile { feeds: vec![feed("payments", "mine-*"), feed("ops", "theirs-too-*")], groups: vec![Group { id: "g1".into(), name: "Mine".into(), ..Group::default() }] })
            .unwrap();
        let fire_code = AlertStore::with_setup(shared.clone(), shared.clone());
        fire_code.save_feeds(&FeedsFile { feeds: vec![feed("ops", "ops-*")], groups: vec![] }).unwrap();

        let open_code = AlertStore::with_setup(own.clone(), shared.clone());
        open_code.adopt_own_feeds();
        let file = fire_code.feeds();
        let names: Vec<&str> = file.feeds.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(names, vec!["ops", "payments"]);
        // Fire Code's own feed is kept as it is.
        assert_eq!(file.feeds[0].index, "ops-*");
        assert_eq!(file.groups.len(), 1);
        // What one saves the other reads.
        let mut changed = open_code.feeds();
        changed.feeds.push(feed("batch", "batch-*"));
        open_code.save_feeds(&changed).unwrap();
        assert!(fire_code.feeds().feeds.iter().any(|f| f.name == "batch"));
        // Each feed's alerts stay each app's own.
        assert_ne!(open_code.root, fire_code.root);
        let _ = std::fs::remove_dir_all(&base);
    }
}
