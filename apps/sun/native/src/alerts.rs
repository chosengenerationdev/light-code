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

/// Alerts kept per feed, newest kept; and how many days back they are kept at most.
pub const KEEP_ALERTS: usize = 3000;
pub const KEEP_DAYS: i64 = 90;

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
    pub enabled: bool,
    /// What the message field holds: `html`, `text` (shown as text, line breaks kept) or `auto` (decided per alert).
    pub message_format: String,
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
            query: String::new(),
            every_secs: 60,
            skill: None,
            source_skills: BTreeMap::new(),
            severity_map: BTreeMap::new(),
            open_hours: 24,
            notify_from: Level::Amber,
            mode: None,
            first_hours: 24,
            enabled: true,
            message_format: "auto".into(),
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
        None
    }

    /// What the executor's `alertFeed` request is given.
    pub fn spec(&self) -> Value {
        serde_json::json!({
            "index": self.index.trim(), "timeField": self.time_field, "htmlField": self.html_field,
            "severityField": self.severity_field, "titleField": self.title_field, "sourceField": self.source_field,
            "skillField": self.skill_field, "query": self.query, "messageFormat": self.message_format,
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
}

impl Default for Level {
    fn default() -> Self {
        Level::Purple
    }
}

/// What state an alert is in now, as the window filters and the tile counts it.
pub fn alert_state(a: &Alert, now: i64, open_hours: u32) -> &'static str {
    if a.dismissed {
        "dismissed"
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

/// A feed's alerts and what has happened to them.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct FeedData {
    /// The newest alert time read (epoch ms): the next poll reads from here.
    pub cursor: Option<i64>,
    pub last_poll: Option<i64>,
    pub last_error: Option<String>,
    pub skipped: Vec<String>,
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
pub fn merge(feed: &Feed, data: &mut FeedData, polled: &[Value], now: i64) -> Vec<String> {
    let mut added = Vec::new();
    for raw in polled {
        let doc = raw.get("id").and_then(Value::as_str).unwrap_or("").to_string();
        if doc.is_empty() {
            continue;
        }
        let at = raw.get("at").and_then(Value::as_i64).unwrap_or(0);
        data.cursor = Some(data.cursor.unwrap_or(0).max(at));
        let key = alert_key(&feed.name, &doc);
        if data.alerts.iter().any(|a| a.key == key) {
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
            fields,
            first_seen: now,
            text: html_text(html).chars().take(4000).collect(),
            format: raw.get("format").and_then(Value::as_str).unwrap_or("").to_string(),
            ..Default::default()
        });
        added.push(key);
    }
    data.alerts.sort_by(|a, b| b.at.cmp(&a.at));
    let oldest = (now - KEEP_DAYS * 86_400) * 1000;
    data.alerts.retain(|a| a.at >= oldest);
    data.alerts.truncate(KEEP_ALERTS);
    added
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
}

impl AlertStore {
    pub fn new(root: PathBuf) -> AlertStore {
        AlertStore { root }
    }
    pub fn feeds(&self) -> FeedsFile {
        std::fs::read_to_string(self.root.join("alert-feeds.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
    }
    pub fn save_feeds(&self, file: &FeedsFile) -> Result<(), String> {
        write_json(&self.root.join("alert-feeds.json"), file)
    }
    fn data_file(&self, feed: &str) -> PathBuf {
        self.root.join("alerts").join(format!("{}.json", safe(feed)))
    }
    pub fn data(&self, feed: &str) -> FeedData {
        std::fs::read_to_string(self.data_file(feed)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
    }
    pub fn save_data(&self, feed: &str, data: &FeedData) -> Result<(), String> {
        write_json(&self.data_file(feed), data)?;
        self.prune_html(feed, data);
        Ok(())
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
    fn prune_html(&self, feed: &str, data: &FeedData) {
        let dir = self.root.join("alerts").join("html").join(safe(feed));
        let Ok(entries) = std::fs::read_dir(&dir) else { return };
        let keep: std::collections::HashSet<String> = data.alerts.iter().map(|a| format!("{}.html", a.key)).collect();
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

/// The page shown around an alert's own HTML: a light frame that reads well, the alert's HTML inside unchanged.
/// Served with `ALERT_POLICY`: no script runs and nothing is fetched (images must be inline `data:`).
pub fn alert_page(html: &str, dark: bool) -> String {
    let (bg, fg) = if dark { ("#1e1f22", "#e6e6e6") } else { ("#ffffff", "#1f2328") };
    format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><style>html,body{{margin:0;background:{bg};color:{fg};}}\
         body{{font:14px/1.5 'Segoe UI',system-ui,sans-serif;padding:18px 22px;word-wrap:break-word;}}\
         table{{border-collapse:collapse;max-width:100%;}}td,th{{border:1px solid rgba(127,127,127,.35);padding:4px 8px;}}\
         img{{max-width:100%;}}pre{{white-space:pre-wrap;}}</style></head><body>{html}</body></html>"
    )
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
        data.alerts[0].acked_until = Some(now + 10);
        assert_eq!(alert_state(&data.alerts[0], now + 20, f.open_hours), "open");
        data.last_error = Some("refused".into());
        assert_eq!(data.level(&f, now), Level::Purple);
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
}
