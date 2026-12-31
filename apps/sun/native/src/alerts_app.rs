//! Alert feeds in the running app (`alerts.rs` is the model): polling each feed's index through the monitoring executor,
//! notifying new alerts at the levels Settings → Monitoring sets, the alerts window (`alerts.html`, a window per feed),
//! what the user does with an alert (acknowledge, snooze, dismiss), the agent's help (explain with the alert's skill,
//! ask in a chat, write a skill where none explains it) and dashboard groups, kept here or shared with the team through
//! its OpenSearch history.
//!
//! A child of `monitoring`, so it uses the executor's requests and the team history exactly as monitors do: Fire Code
//! has no network of its own (invariant 2), the executor host reads the index (`monitoring/alertFeed.ts`).

use super::*;
use crate::alerts::{self, alert_state, Alert, Feed, FeedData, Group};
use std::collections::BTreeMap;

/// How often the team's shared groups are read.
const TEAM_GROUPS_EVERY: Duration = Duration::from_secs(300);
/// The window's name for a feed: grid windows and their messages are keyed by it.
pub const FEED_PREFIX: &str = "feed:";

/// What `Monitoring` holds for alert feeds.
pub struct FeedState {
    pub store: alerts::AlertStore,
    pub file: alerts::FeedsFile,
    data: HashMap<String, FeedData>,
    polling: std::collections::HashSet<String>,
    last_poll: HashMap<String, Instant>,
    /// A poll came back with a whole page: the next one goes at once.
    more: std::collections::HashSet<String>,
    /// The alerts each feed's last notification was about, for its Acknowledge button.
    announced: HashMap<String, Vec<String>>,
    /// Whether each skill named by an alert exists in the settings monitoring runs with (as last asked).
    known_skills: HashMap<String, bool>,
    groups_read: Option<Instant>,
    pub groups_error: Option<String>,
    /// Feeds are written by a thread of their own: a busy feed's file is tens of megabytes, and the window must not
    /// wait for the disk (the newest copy of each feed is written; older queued copies are skipped).
    writer: std::sync::mpsc::Sender<(String, FeedData)>,
    /// The team's shared feeds, as last read (`Share with the team…` / `Add from the team…`).
    pub team_feeds: Vec<Value>,
    team_feeds_read: Option<Instant>,
    /// When what people did with each feed's alerts was last read from the team's index.
    actions_read: HashMap<String, Instant>,
    /// Feeds whose monitoring agent is deciding now (one request per feed at a time).
    agent_busy: std::collections::HashSet<String>,
    /// When each feed's agent last failed to answer: the next try waits `AGENT_RETRY`.
    agent_wait: HashMap<String, Instant>,
    /// Feeds whose unanswered alerts from before this start were put back.
    agent_resumed: std::collections::HashSet<String>,
    /// When each feed was last looked over for the agent (epoch seconds), and successes to send it once more.
    agent_looked: HashMap<String, i64>,
    agent_again: HashMap<String, Vec<String>>,
    /// Feeds whose failed jobs are being looked up in AutoSys, and when the next look may be after AutoSys was not
    /// connected or could not be asked.
    jobs_busy: std::collections::HashSet<String>,
    jobs_wait: HashMap<String, Instant>,
    /// This person's user id, as the team's index records it (from the answer to the first action written), so their
    /// own actions read back are not applied a second time.
    me: Option<String>,
}

/// How often what colleagues did with a feed's alerts is read.
const ACTIONS_EVERY: Duration = Duration::from_secs(60);
/// Alerts sent to a monitoring agent at once.
const AGENT_BATCH: usize = 20;
/// How often one alert is sent when no decision comes back, and the pause between.
const AGENT_TRIES: u32 = 3;
const AGENT_RETRY: Duration = Duration::from_secs(120);
/// How long AutoSys is left alone when it is not connected or could not be asked.
const JOBS_RETRY: Duration = Duration::from_secs(900);

/// What a window's operation is called in the team's record.
fn action_word(op: &str) -> Option<&'static str> {
    Some(match op {
        "ack" => "acknowledge",
        "unack" => "unacknowledge",
        "snooze" => "snooze",
        "unsnooze" => "unsnooze",
        "dismiss" => "dismiss",
        "restore" => "restore",
        _ => return None,
    })
}

/// One action as the executor's `recordActions` takes it (who is filled there).
fn action_record(feed: &str, a: &Alert, action: &str, now: i64, comment: Option<&str>, until: Option<i64>, agent: bool) -> Value {
    json!({
        "feed": feed, "doc": a.doc, "key": a.key, "action": action, "at": now,
        "comment": comment.map(str::trim).filter(|c| !c.is_empty()), "until": until, "agent": agent,
        "title": a.title, "source": a.source, "severity": a.severity, "alertAt": a.at, "sameKey": a.same_key,
    })
}

/// The thread that writes feeds' alerts to disk, newest copy first, and removes the message files of alerts no longer
/// kept at most every ten minutes per feed.
fn spawn_writer(store: alerts::AlertStore) -> std::sync::mpsc::Sender<(String, FeedData)> {
    let (send, receive) = std::sync::mpsc::channel::<(String, FeedData)>();
    std::thread::spawn(move || {
        let mut pruned: HashMap<String, Instant> = HashMap::new();
        while let Ok(first) = receive.recv() {
            let mut newest: HashMap<String, FeedData> = HashMap::new();
            newest.insert(first.0, first.1);
            while let Ok((name, data)) = receive.try_recv() {
                newest.insert(name, data);
            }
            for (name, data) in newest {
                let _ = store.write_data(&name, &data);
                if pruned.get(&name).map(|t| t.elapsed() >= Duration::from_secs(600)).unwrap_or(true) {
                    pruned.insert(name.clone(), Instant::now());
                    store.prune_html(&name, &data);
                }
            }
        }
    });
    send
}

impl FeedState {
    pub fn new(root: PathBuf) -> FeedState {
        let store = alerts::AlertStore::new(root);
        store.adopt_own_feeds();
        let _ = alerts::ROOT.set(store.root.clone());
        FeedState {
            file: store.feeds(),
            writer: spawn_writer(store.clone()),
            team_feeds: Vec::new(),
            team_feeds_read: None,
            actions_read: HashMap::new(),
            agent_busy: Default::default(),
            agent_wait: HashMap::new(),
            agent_resumed: Default::default(),
            agent_looked: HashMap::new(),
            agent_again: HashMap::new(),
            jobs_busy: Default::default(),
            jobs_wait: HashMap::new(),
            me: None,
            store,
            data: HashMap::new(),
            polling: Default::default(),
            last_poll: HashMap::new(),
            more: Default::default(),
            announced: HashMap::new(),
            known_skills: HashMap::new(),
            groups_read: None,
            groups_error: None,
        }
    }
    fn feed(&self, name: &str) -> Option<&Feed> {
        self.file.feeds.iter().find(|f| f.name == name)
    }
    fn data(&mut self, name: &str) -> &mut FeedData {
        if !self.data.contains_key(name) {
            let loaded = self.store.data(name);
            self.data.insert(name.to_string(), loaded);
        }
        self.data.get_mut(name).expect("loaded above")
    }
    /// A feed's data without keeping it: the cached copy, else read from disk.
    fn data_ref(&self, name: &str) -> std::borrow::Cow<'_, FeedData> {
        // Borrowed when loaded: a busy feed holds tens of thousands of alerts, and the dashboard asks every few seconds.
        match self.data.get(name) {
            Some(data) => std::borrow::Cow::Borrowed(data),
            None => std::borrow::Cow::Owned(self.store.data(name)),
        }
    }
    fn save(&mut self, name: &str) {
        if let Some(data) = self.data.get(name) {
            let _ = self.writer.send((name.to_string(), data.clone()));
        }
    }
    pub fn wants_executor(&self) -> bool {
        self.file.feeds.iter().any(|f| f.enabled)
    }
}

/// One alert as the window gets it: what the list, filters and detail need, with the text cut to an excerpt for search
/// (the message itself is shown from its file) - a busy feed's window is sent tens of thousands of these.
fn alert_view(feed: &Feed, a: &Alert, now: i64, known: &HashMap<String, bool>) -> Value {
    let skill = feed.skill_for(a);
    let text: String = a.text.chars().take(300).collect();
    json!({
        "key": a.key, "at": a.at, "severity": a.severity, "level": a.level, "title": a.title, "source": a.source,
        "fields": a.fields, "seen": a.seen, "ackedAt": a.acked_at, "ackedUntil": a.acked_until, "dismissed": a.dismissed,
        "snoozedUntil": a.snoozed_until, "text": text, "format": a.format, "hidden": a.hidden, "repaired": a.repaired,
        "repairMissing": a.repair_missing, "past": a.past, "actions": a.actions, "agentNote": a.agent_note, "jobWatch": a.job_watch,
        "state": alert_state(a, now, feed.open_hours),
        "signature": alerts::signature(a),
        "skillName": skill,
        "skillKnown": skill.as_ref().and_then(|s| known.get(s).copied()),
    })
}

fn keys_of(args: &Value) -> Vec<String> {
    match args.get("keys") {
        Some(Value::Array(list)) => list.iter().filter_map(Value::as_str).map(String::from).collect(),
        _ => args.get("key").and_then(Value::as_str).map(|k| vec![k.to_string()]).unwrap_or_default(),
    }
}

fn iso(ms: i64) -> String {
    let secs = ms.div_euclid(1000);
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    // Civil date from days since 1970 (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!("{y:04}-{m:02}-{d:02} {:02}:{:02}:{:02} UTC", rem / 3600, rem % 3600 / 60, rem % 60)
}

/// `agent_facts`' times for the agent: `{{ms}}` as UTC.
fn times_in_utc(fact: &str) -> String {
    let mut out = String::new();
    let mut rest = fact;
    while let Some(at) = rest.find("{{") {
        let Some(end) = rest[at..].find("}}") else { break };
        out.push_str(&rest[..at]);
        match rest[at + 2..at + end].parse::<i64>() {
            Ok(ms) => out.push_str(&iso(ms)),
            Err(_) => out.push_str(&rest[at..at + end + 2]),
        }
        rest = &rest[at + end + 2..];
    }
    out + rest
}

impl App {
    // ─── Polling ─────────────────────────────────────────────────────────────

    /// From the monitoring tick: poll each feed that is due, and read the team's shared groups now and then.
    pub(crate) fn feeds_tick(&mut self, webview: &WebView) {
        if self.monitoring.settings.scheduler_stopped {
            return;
        }
        let now = monitor::now_secs();
        let feeds: Vec<Feed> = self.monitoring.feeds.file.feeds.iter().filter(|f| f.enabled).cloned().collect();
        for feed in feeds {
            if self.monitoring.feeds.polling.contains(&feed.name) || self.monitoring.feeds.data(&feed.name).paused {
                continue;
            }
            let due = self.monitoring.feeds.more.contains(&feed.name) || self.monitoring.feeds.last_poll.get(&feed.name).map(|t| t.elapsed().as_secs() >= feed.every_secs).unwrap_or(true);
            if due {
                self.poll_feed(&feed, now, webview);
            }
        }
        let shared_wanted = self.team_ready().is_ok();
        let reading = self.monitoring.pending.values().any(|p| matches!(p, Pending::Groups { .. }));
        if shared_wanted && !reading && self.monitoring.feeds.groups_read.map(|t| t.elapsed() >= TEAM_GROUPS_EVERY).unwrap_or(true) {
            self.monitoring.feeds.groups_read = Some(Instant::now());
            let _ = self.store_request("groups", json!({}), Pending::Groups { started: Instant::now() });
        }
        let reading_feeds = self.monitoring.pending.values().any(|p| matches!(p, Pending::TeamFeeds { .. }));
        if shared_wanted && !reading_feeds && self.monitoring.feeds.team_feeds_read.map(|t| t.elapsed() >= TEAM_GROUPS_EVERY).unwrap_or(true) {
            self.monitoring.feeds.team_feeds_read = Some(Instant::now());
            let _ = self.store_request("feeds", json!({}), Pending::TeamFeeds { started: Instant::now() });
        }
        // What colleagues did with each feed's alerts, from the team's index.
        if shared_wanted {
            let names: Vec<String> = self.monitoring.feeds.file.feeds.iter().filter(|f| f.enabled).map(|f| f.name.clone()).collect();
            for name in names {
                let busy = self.monitoring.pending.values().any(|p| matches!(p, Pending::FeedActions { feed, .. } if *feed == name));
                if busy || self.monitoring.feeds.actions_read.get(&name).map(|t| t.elapsed() < ACTIONS_EVERY).unwrap_or(false) {
                    continue;
                }
                self.monitoring.feeds.actions_read.insert(name.clone(), Instant::now());
                let since = self.monitoring.feeds.data(&name).actions_cursor.unwrap_or(now - 30 * 86_400);
                let _ = self.store_request("actions", json!({ "feed": name, "since": since }), Pending::FeedActions { feed: name.clone(), started: Instant::now() });
            }
        }
        // A monitoring agent that has alerts waiting (a batch left over, or a request that failed to go).
        let agents: Vec<Feed> = self.monitoring.feeds.file.feeds.iter().filter(|f| f.enabled && f.agent.enabled).cloned().collect();
        for feed in agents {
            self.run_agent(&feed);
            self.check_jobs(&feed);
        }
    }

    /// Open problems whose AutoSys job is due to be looked up again (`alerts::job_check_due`), a batch at a time.
    fn check_jobs(&mut self, feed: &Feed) {
        if !feed.agent.check_jobs || self.monitoring.feeds.jobs_busy.contains(&feed.name) || self.fire_code_does_the_telling() {
            return;
        }
        if self.monitoring.feeds.jobs_wait.get(&feed.name).map(|t| t.elapsed() < JOBS_RETRY).unwrap_or(false) {
            return;
        }
        let now = monitor::now_secs();
        let batch: Vec<Value> = {
            let root = self.monitoring.feeds.store.root.clone();
            let data = self.monitoring.feeds.data_ref(&feed.name);
            let Some(since) = data.agent_since else { return };
            data.alerts
                .iter()
                .filter(|a| alerts::job_check_due(a, since, now))
                .take(AGENT_BATCH)
                .map(|a| {
                    let mut sent = json!({ "key": a.key, "title": a.title, "source": a.source, "level": a.level.meaning(), "atMs": a.at, "sameKey": a.same_key, "fields": a.fields, "text": alerts::full_text(&root, &feed.name, a).chars().take(3000).collect::<String>() });
                    if let Some(w) = &a.job_watch {
                        sent["jobs"] = json!(w.jobs);
                        sent["seen"] = json!(w.seen);
                    }
                    sent
                })
                .collect()
        };
        if batch.is_empty() {
            return;
        }
        let request = json!({ "kind": "jobCheck", "feed": feed.shown_title(), "profileId": feed.agent.profile_id, "model": feed.agent.model, "alerts": batch });
        match self.exec_request(request, Pending::JobCheck { feed: feed.name.clone(), started: Instant::now() }) {
            Ok(_) => {
                self.monitoring.feeds.jobs_busy.insert(feed.name.clone());
            }
            Err(_) => {
                self.monitoring.feeds.jobs_wait.insert(feed.name.clone(), Instant::now());
            }
        }
    }

    fn jobs_checked(&mut self, name: &str, result: Result<Value, String>, webview: &WebView) {
        self.monitoring.feeds.jobs_busy.remove(name);
        let answer = match result {
            Ok(answer) if answer.get("enabled").and_then(Value::as_bool) == Some(true) => answer,
            other => {
                self.monitoring.feeds.jobs_wait.insert(name.to_string(), Instant::now());
                // Not connected is no fault; anything else is said where the agent's other failures are.
                if let Err(error) = other {
                    self.monitoring.feeds.data(name).agent_error = Some(format!("Failed jobs could not be looked up in AutoSys: {error}"));
                    let message = self.feed_patch(name, &[], &[]);
                    self.monitoring.grid_out.push((format!("{FEED_PREFIX}{name}"), message));
                }
                return;
            }
        };
        let results = answer.get("results").and_then(Value::as_array).cloned().unwrap_or_default();
        let now = monitor::now_secs();
        let (changed, actions) = alerts::apply_job_checks(self.monitoring.feeds.data(name), &results, now);
        self.agent_applied(name, &changed, actions, now, webview);
    }

    fn poll_feed(&mut self, feed: &Feed, now: i64, webview: &WebView) {
        self.monitoring.feeds.last_poll.insert(feed.name.clone(), Instant::now());
        let catching_up = self.monitoring.feeds.more.remove(&feed.name);
        let cursor = self.monitoring.feeds.data(&feed.name).cursor;
        let after = alerts::read_from(cursor, feed.first_hours, catching_up, now);
        let mut args = feed.spec();
        args["after"] = json!(after);
        args["size"] = json!(200);
        let request = json!({ "kind": "alertFeed", "op": "poll", "storeId": feed.store_id, "args": args });
        match self.exec_request(request, Pending::FeedPoll { feed: feed.name.clone(), started: Instant::now() }) {
            Ok(_) => {
                self.monitoring.feeds.polling.insert(feed.name.clone());
            }
            Err(error) => {
                let data = self.monitoring.feeds.data(&feed.name);
                data.last_error = Some(error);
                self.monitoring.feeds.save(&feed.name);
                self.push_monitors(webview);
            }
        }
    }

    /// An answer to one of the alert feeds' requests.
    pub(super) fn feed_answered(&mut self, pending: Pending, result: Result<Value, String>, webview: &WebView) {
        match pending {
            Pending::FeedPoll { feed, .. } => self.feed_polled(&feed, result, webview),
            Pending::AgentTools { .. } => {
                let reply = match result {
                    Ok(data) => json!({ "type": "monitorReply", "op": "feedAgentTools", "ok": true, "data": data }),
                    Err(error) => json!({ "type": "monitorReply", "op": "feedAgentTools", "ok": false, "error": error }),
                };
                self.monitoring.shell_out_quiet.push(reply);
            }
            Pending::FeedTest { .. } => {
                let reply = match result {
                    Ok(data) => json!({ "type": "monitorReply", "op": "feedTest", "ok": true, "data": data }),
                    Err(error) => json!({ "type": "monitorReply", "op": "feedTest", "ok": false, "error": error }),
                };
                self.monitoring.shell_out_quiet.push(reply);
            }
            Pending::FeedExplain { feed, key, .. } => {
                let message = match result {
                    Ok(text) => json!({ "type": "explanation", "key": key, "ok": true, "text": text.as_str().unwrap_or("") }),
                    Err(error) => json!({ "type": "explanation", "key": key, "ok": false, "error": error }),
                };
                self.monitoring.grid_out.push((format!("{FEED_PREFIX}{feed}"), message));
            }
            Pending::FeedRepair { feed, key, .. } => {
                let window = format!("{FEED_PREFIX}{feed}");
                let root = self.monitoring.feeds.store.root.clone();
                match result.and_then(|v| v.as_str().map(String::from).ok_or_else(|| "The agent gave back no HTML.".to_string())) {
                    Ok(html) => {
                        let recorded = std::fs::read_to_string(alerts::html_path(&root, &feed, &key)).unwrap_or_default();
                        let missing = alerts::words_missing(&recorded, &html);
                        let file = alerts::repaired_path(&root, &feed, &key);
                        if let Some(parent) = file.parent() {
                            let _ = std::fs::create_dir_all(parent);
                        }
                        match std::fs::write(&file, &html) {
                            Ok(()) => {
                                let data = self.monitoring.feeds.data(&feed);
                                if let Some(a) = data.alerts.iter_mut().find(|a| a.key == key) {
                                    a.repaired = true;
                                    a.repair_missing = missing.clone();
                                }
                                self.monitoring.feeds.save(&feed);
                                self.monitoring.grid_out.push((window.clone(), json!({ "type": "repaired", "key": key, "ok": true, "missing": missing })));
                                let message = self.feed_patch(&feed, &[key.clone()], &[]);
                                self.monitoring.grid_out.push((window, message));
                            }
                            Err(e) => self.monitoring.grid_out.push((window, json!({ "type": "repaired", "key": key, "ok": false, "error": format!("Could not keep the repair: {e}") }))),
                        }
                    }
                    Err(error) => self.monitoring.grid_out.push((window, json!({ "type": "repaired", "key": key, "ok": false, "error": error }))),
                }
            }
            Pending::SkillCheck { names, feed, .. } => {
                if let Ok(Value::Array(found)) = &result {
                    for name in names {
                        let here = found.iter().any(|f| f.as_str() == Some(name.as_str()));
                        self.monitoring.feeds.known_skills.insert(name, here);
                    }
                    let message = self.feed_message(&feed);
                    self.monitoring.grid_out.push((format!("{FEED_PREFIX}{feed}"), message));
                }
            }
            Pending::Groups { .. } => match result {
                Ok(Value::Array(list)) => {
                    self.monitoring.feeds.groups_error = None;
                    let team: Vec<Group> = list.into_iter().filter_map(|g| serde_json::from_value::<Group>(g).ok()).map(|g| Group { shared: true, ..g }).collect();
                    // The team's list is the truth for shared groups: colleagues' new ones arrive, removed ones go.
                    let file = &mut self.monitoring.feeds.file;
                    let before = file.groups.clone();
                    file.groups.retain(|g| !g.shared);
                    file.groups.extend(team);
                    if file.groups != before {
                        let _ = self.monitoring.feeds.store.save_feeds(&self.monitoring.feeds.file);
                        self.push_monitors(webview);
                    }
                }
                Ok(_) => {}
                Err(error) => self.monitoring.feeds.groups_error = Some(error),
            },
            Pending::FeedPast { feed, key, .. } => {
                let message = match result {
                    Ok(data) => {
                        let past = alerts::Past {
                            same: data.get("same").and_then(Value::as_u64).unwrap_or(0) as u32,
                            more: data.get("more").and_then(Value::as_bool).unwrap_or(false),
                            first: data.get("first").and_then(Value::as_i64),
                            last: data.get("last").and_then(Value::as_i64),
                            similar: data.get("similar").and_then(Value::as_u64).unwrap_or(0) as u32,
                            kinds: data.get("kinds").and_then(Value::as_array).cloned().unwrap_or_default().into_iter().take(20).collect(),
                        };
                        if let Some(a) = self.monitoring.feeds.data(&feed).alerts.iter_mut().find(|a| a.key == key) {
                            a.past = Some(past);
                        }
                        self.monitoring.feeds.save(&feed);
                        json!({ "type": "pastAlerts", "key": key, "ok": true, "data": data })
                    }
                    Err(error) => json!({ "type": "pastAlerts", "key": key, "ok": false, "error": error }),
                };
                self.monitoring.grid_out.push((format!("{FEED_PREFIX}{feed}"), message));
                let patch = self.feed_patch(&feed, &[key], &[]);
                self.monitoring.grid_out.push((format!("{FEED_PREFIX}{feed}"), patch));
            }
            Pending::FeedActions { feed, .. } => self.actions_read(&feed, result),
            Pending::ActionWrite { feed, .. } => {
                match result {
                    Ok(answer) => {
                        if let Some(id) = answer.get("byId").and_then(Value::as_str).filter(|id| !id.is_empty()) {
                            self.monitoring.feeds.me = Some(id.to_string());
                        }
                        let data = self.monitoring.feeds.data(&feed);
                        data.actions_error = None;
                        // Read back soon, so what was just done shows with who did it.
                        self.monitoring.feeds.actions_read.remove(&feed);
                    }
                    Err(error) => self.monitoring.feeds.data(&feed).actions_error = Some(format!("What was done here was not recorded for the team: {error}")),
                }
                self.monitoring.feeds.save(&feed);
                let message = self.feed_patch(&feed, &[], &[]);
                self.monitoring.grid_out.push((format!("{FEED_PREFIX}{feed}"), message));
            }
            Pending::JobCheck { feed, .. } => self.jobs_checked(&feed, result, webview),
            Pending::FeedAgent { feed, keys, earlier, .. } => self.agent_decided(&feed, &keys, &earlier, result, webview),
            Pending::FeedReview { feed, keys, earlier, why, .. } => self.agent_reviewed(&feed, &keys, &earlier, why, result, webview),
            Pending::FeedSearch { feed, .. } => {
                let message = match result {
                    Ok(mut data) => {
                        let local: std::collections::HashSet<String> = self.monitoring.feeds.data_ref(&feed).alerts.iter().map(|a| a.key.clone()).collect();
                        if let Some(list) = data.get_mut("alerts").and_then(Value::as_array_mut) {
                            for item in list.iter_mut() {
                                let key = alerts::alert_key(&feed, item.get("id").and_then(Value::as_str).unwrap_or(""));
                                item["local"] = json!(local.contains(&key));
                                item["key"] = json!(key);
                            }
                        }
                        json!({ "type": "searchResults", "ok": true, "data": data })
                    }
                    Err(error) => json!({ "type": "searchResults", "ok": false, "error": error }),
                };
                self.monitoring.grid_out.push((format!("{FEED_PREFIX}{feed}"), message));
            }
            Pending::TeamFeeds { .. } => match result {
                Ok(Value::Array(list)) => {
                    self.monitoring.feeds.team_feeds = list;
                    self.push_monitors(webview);
                }
                Ok(_) => {}
                Err(error) => self.monitoring.feeds.groups_error = Some(format!("The team's shared alert feeds could not be read: {error}")),
            },
            Pending::TeamFeedWrite { .. } => {
                if let Err(error) = result {
                    self.monitoring.feeds.groups_error = Some(format!("The feed was saved here but its sharing did not change: {error}"));
                    self.push_monitors(webview);
                }
                self.monitoring.feeds.team_feeds_read = None;
            }
            Pending::GroupWrite { .. } => {
                if let Err(error) = result {
                    self.monitoring.feeds.groups_error = Some(format!("The group was saved here but not shared: {error}"));
                    self.push_monitors(webview);
                } else {
                    self.monitoring.feeds.groups_read = None;
                }
            }
            _ => {}
        }
    }

    fn feed_polled(&mut self, name: &str, result: Result<Value, String>, webview: &WebView) {
        self.monitoring.feeds.polling.remove(name);
        let Some(feed) = self.monitoring.feeds.feed(name).cloned() else { return };
        let now = monitor::now_secs();
        let answer = match result {
            Ok(answer) => answer,
            Err(error) => {
                let data = self.monitoring.feeds.data(name);
                data.last_error = Some(error);
                data.last_poll = Some(now);
                self.monitoring.feeds.save(name);
                self.push_monitors(webview);
                return;
            }
        };
        let polled: Vec<Value> = answer.get("alerts").and_then(Value::as_array).cloned().unwrap_or_default();
        for raw in &polled {
            if let (Some(doc), Some(html)) = (raw.get("id").and_then(Value::as_str), raw.get("html").and_then(Value::as_str)) {
                let key = alerts::alert_key(&feed.name, doc);
                if !self.monitoring.feeds.store.html_file(&feed.name, &key).is_file() {
                    self.monitoring.feeds.store.save_html(&feed.name, &key, html);
                }
            }
        }
        if answer.get("more") == Some(&Value::Bool(true)) {
            self.monitoring.feeds.more.insert(name.to_string());
        }
        let data = self.monitoring.feeds.data(name);
        let (added, removed) = alerts::merge_counting(&feed, data, &polled, now);
        let first = !data.polled_once;
        data.polled_once = true;
        data.last_poll = Some(now);
        data.last_error = None;
        data.skipped = answer.get("skipped").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).map(String::from).collect()).unwrap_or_default();
        self.monitoring.feeds.save(name);
        // The first poll shows what was already there; only alerts arriving afterwards are told.
        if !first && !added.is_empty() {
            self.announce_feed(&feed, &added);
        }
        self.push_monitors(webview);
        let message = self.feed_patch(name, &added, &removed);
        self.monitoring.grid_out.push((format!("{FEED_PREFIX}{name}"), message));
        if !added.is_empty() && !first {
            self.run_agent(&feed);
        }
    }

    /// What colleagues (and this computer) did with a feed's alerts, read from the team's index: added to each alert.
    fn actions_read(&mut self, name: &str, result: Result<Value, String>) {
        let window = format!("{FEED_PREFIX}{name}");
        let list = match result {
            Ok(Value::Array(list)) => list,
            Ok(_) => Vec::new(),
            Err(error) => {
                self.monitoring.feeds.data(name).actions_error = Some(format!("What colleagues did could not be read: {error}"));
                self.monitoring.feeds.save(name);
                let message = self.feed_patch(name, &[], &[]);
                self.monitoring.grid_out.push((window, message));
                return;
            }
        };
        let full = list.len() >= 1000;
        let feed = self.monitoring.feeds.feed(name).cloned().unwrap_or_default();
        let me = self.monitoring.feeds.me.clone();
        let now = monitor::now_secs();
        let data = self.monitoring.feeds.data(name);
        data.actions_error = None;
        let mut changed: Vec<String> = Vec::new();
        for raw in list {
            let at = raw.get("at").and_then(Value::as_i64).unwrap_or(0);
            data.actions_cursor = Some(data.actions_cursor.unwrap_or(0).max(at));
            let Some(key) = raw.get("key").and_then(Value::as_str) else { continue };
            let Some(alert) = data.alerts.iter_mut().find(|a| a.key == key) else { continue };
            let note = alerts::ActionNote {
                action: raw.get("action").and_then(Value::as_str).unwrap_or("").to_string(),
                by: raw.get("by").and_then(Value::as_str).unwrap_or("").to_string(),
                by_id: raw.get("byId").and_then(Value::as_str).unwrap_or("").to_string(),
                at,
                comment: raw.get("comment").and_then(Value::as_str).map(String::from).filter(|c| !c.is_empty()),
                agent: raw.get("agent").and_then(Value::as_bool).unwrap_or(false),
                until: raw.get("until").and_then(Value::as_i64),
            };
            // Read oldest first, so with actions shared a colleague's later restore undoes an earlier dismissal. This
            // person's own actions are already applied here.
            let mine = me.as_deref().is_some_and(|id| id.eq_ignore_ascii_case(&note.by_id));
            let shared = !mine && alerts::apply_shared_action(&feed, alert, &note, now);
            if (alerts::add_action(alert, note) || shared) && !changed.contains(&alert.key) {
                changed.push(alert.key.clone());
            }
        }
        if full {
            self.monitoring.feeds.actions_read.remove(name);
        }
        self.monitoring.feeds.save(name);
        if !changed.is_empty() {
            let message = self.feed_patch(name, &changed, &[]);
            self.monitoring.grid_out.push((window, message));
        }
    }

    /// Records what was done here with these alerts in the team's index; nothing when there is no team history.
    fn record_actions(&mut self, feed: &str, actions: Vec<Value>) {
        if actions.is_empty() || self.team_ready().is_err() {
            return;
        }
        if let Err(error) = self.store_request("recordActions", json!({ "actions": actions }), Pending::ActionWrite { feed: feed.to_string(), started: Instant::now() }) {
            self.monitoring.feeds.data(feed).actions_error = Some(format!("What was done here was not recorded for the team: {error}"));
        }
    }

    /// Sends the feed's monitoring agent the alerts it has not seen - arrived since it was switched on, at a level it may
    /// decide for, nobody having done anything with them yet - a batch at a time. Also a success it has already seen, when
    /// the failure it ends was indexed only afterwards.
    fn run_agent(&mut self, feed: &Feed) {
        if !feed.agent.enabled || self.monitoring.feeds.agent_busy.contains(&feed.name) || self.fire_code_does_the_telling() {
            return;
        }
        if self.monitoring.feeds.agent_wait.get(&feed.name).map(|t| t.elapsed() < AGENT_RETRY).unwrap_or(false) {
            return;
        }
        let now = monitor::now_secs();
        let resumed = !self.monitoring.feeds.agent_resumed.insert(feed.name.clone());
        let looked = self.monitoring.feeds.agent_looked.insert(feed.name.clone(), now);
        let mut again = self.monitoring.feeds.agent_again.remove(&feed.name).unwrap_or_default();
        let data = self.monitoring.feeds.data(&feed.name);
        let since = *data.agent_since.get_or_insert(now);
        if !resumed {
            // Fire Code closed before the answer: those are sent again.
            for a in data.alerts.iter_mut().filter(|a| a.triaged && a.agent_note.is_none() && a.agent_sent_at.is_some() && a.first_seen >= now - 86_400 && a.agent_tries < AGENT_TRIES) {
                a.triaged = false;
            }
        }
        // Problems that came since the last look, after the success that ends them had been decided.
        let fresh: Vec<&Alert> = data.alerts.iter().filter(|p| looked.map(|l| p.first_seen >= l).unwrap_or(false) && p.first_seen >= since && p.level.needs_attention() && !p.dismissed && !p.hidden && !alerts::person_acted(p)).collect();
        if feed.agent.resolve_problems && !fresh.is_empty() {
            for p in fresh.iter().take(50) {
                for r in alerts::later_related(&data.alerts, p) {
                    let late = !r.level.needs_attention() && r.triaged && r.agent_sent_at.map(|s| s <= p.first_seen).unwrap_or(false) && alerts::agent_allows(&feed.agent, r.level).is_some();
                    if late && !again.contains(&r.key) && alerts::open_earlier(&data.alerts, r).iter().any(|e| e.key == p.key) {
                        again.push(r.key.clone());
                    }
                }
            }
        }
        let mut keys: Vec<String> = Vec::new();
        for a in data.alerts.iter_mut() {
            if keys.len() >= AGENT_BATCH {
                break;
            }
            let wanted = again.contains(&a.key);
            if !wanted && (a.triaged || a.first_seen < since || a.hidden || a.dismissed || a.acked_at.is_some() || !a.actions.is_empty() || alerts::agent_allows(&feed.agent, a.level).is_none()) {
                continue;
            }
            a.triaged = true;
            a.agent_tries += 1;
            a.agent_sent_at = Some(now);
            keys.push(a.key.clone());
        }
        again.retain(|k| !keys.contains(k));
        if !again.is_empty() {
            self.monitoring.feeds.agent_again.insert(feed.name.clone(), again);
        }
        if keys.is_empty() {
            return;
        }
        let (batch, earlier) = self.agent_batch(feed, &keys, false);
        self.monitoring.feeds.save(&feed.name);
        let request = self.agent_request(feed, batch);
        match self.exec_request(request, Pending::FeedAgent { feed: feed.name.clone(), keys: keys.clone(), earlier, started: Instant::now() }) {
            Ok(_) => {
                self.monitoring.feeds.agent_busy.insert(feed.name.clone());
            }
            Err(error) => {
                self.monitoring.feeds.data(&feed.name).agent_error = Some(error);
                self.agent_again_later(&feed.name, &keys);
                self.monitoring.feeds.save(&feed.name);
            }
        }
    }

    /// Alerts the agent gave no decision for - its request failed, or it left them out - are sent again after a pause, at
    /// most `AGENT_TRIES` times in all. They used to be marked as sent and never looked at again.
    fn agent_again_later(&mut self, name: &str, keys: &[String]) {
        let mut any = false;
        for a in self.monitoring.feeds.data(name).alerts.iter_mut().filter(|a| keys.contains(&a.key)) {
            if a.agent_tries < AGENT_TRIES {
                a.triaged = false;
                any = true;
            }
        }
        if any {
            self.monitoring.feeds.agent_wait.insert(name.to_string(), Instant::now());
        }
    }

    /// Alerts as the agent is sent them, and the earlier problems each may end. `review`: a check the user asked for, with
    /// what came after each and what Fire Code recorded.
    fn agent_batch(&self, feed: &Feed, keys: &[String], review: bool) -> (Vec<Value>, Vec<(String, String)>) {
        // The whole message, not the kept excerpt, for each alert sent.
        let root = self.monitoring.feeds.store.root.clone();
        let data = self.monitoring.feeds.data_ref(&feed.name);
        let brief = |e: &Alert| json!({ "key": e.key, "title": e.title, "severity": e.severity, "source": e.source, "at": iso(e.at), "text": alerts::full_text(&root, &feed.name, e).chars().take(800).collect::<String>() });
        let mut pairs: Vec<(String, String)> = Vec::new();
        let batch = keys
            .iter()
            .filter_map(|k| data.alerts.iter().find(|a| &a.key == k))
            .map(|a| {
                // Problems still open about the same thing: a recovery message may say they are over.
                let earlier: Vec<Value> = if feed.agent.resolve_problems {
                    alerts::open_earlier(&data.alerts, a)
                        .into_iter()
                        .map(|e| {
                            pairs.push((a.key.clone(), e.key.clone()));
                            brief(e)
                        })
                        .collect()
                } else {
                    Vec::new()
                };
                let allowed = if review { alerts::review_allows(&feed.agent, a.level) } else { alerts::agent_allows(&feed.agent, a.level).unwrap_or_default() };
                let mut sent = json!({
                    "key": a.key, "doc": a.doc, "sameKey": a.same_key, "title": a.title, "severity": a.severity, "level": a.level.meaning(), "source": a.source, "at": iso(a.at), "atMs": a.at,
                    "text": alerts::full_text(&root, &feed.name, a).chars().take(1500).collect::<String>(),
                    "allowed": allowed, "earlier": earlier,
                });
                if let Some(w) = a.job_watch.as_ref().filter(|w| !w.jobs.is_empty()) {
                    sent["job"] = json!(format!("AutoSys at {}: {}", iso(w.at * 1000), w.state));
                }
                if review {
                    sent["later"] = json!(alerts::later_related(&data.alerts, a).into_iter().map(|e| brief(e)).collect::<Vec<_>>());
                    sent["facts"] = json!(alerts::agent_facts(feed, &data, a).iter().map(|f| times_in_utc(f)).collect::<Vec<_>>());
                }
                sent
            })
            .collect();
        (batch, pairs)
    }

    fn agent_request(&self, feed: &Feed, batch: Vec<Value>) -> Value {
        // Every feed, so the agent's alert tools can look across them (an alert elsewhere at the same time), and the team's
        // index for what people did before with the same alert.
        let team = self.team_ready().ok().map(|(store, index)| json!({ "storeId": store, "index": index }));
        json!({ "kind": "alertAgent", "feed": feed.shown_title(), "feedName": feed.name, "feeds": self.feed_infos(), "team": team, "prompt": feed.agent.prompt_to_send(), "skill": feed.agent.skill.trim(), "tools": feed.agent.tools, "profileId": feed.agent.profile_id, "model": feed.agent.model, "alerts": batch, "storeId": feed.store_id, "spec": feed.spec() })
    }

    /// "Check again" and "Ask why" on an alert (asked for: "question it on why it didn't take certain action", "a button to
    /// ask agent to redo the full check again"). The recorded facts go to the window at once; the agent's answer follows.
    /// A check may act, on the alerts it was asked about only; a question changes nothing.
    fn agent_review(&mut self, name: &str, args: &Value) -> Result<Value, String> {
        let feed = self.monitoring.feeds.feed(name).cloned().ok_or("No such alert feed.")?;
        let why = args.get("mode").and_then(Value::as_str) == Some("why");
        let mut keys = keys_of(args);
        let _ = self.monitoring.feeds.data(name);
        keys.retain(|k| self.monitoring.feeds.data_ref(name).alerts.iter().any(|a| &a.key == k));
        keys.truncate(if why { 1 } else { AGENT_BATCH });
        if keys.is_empty() {
            return Err("That alert is no longer kept.".into());
        }
        if self.monitoring.pending.values().any(|p| matches!(p, Pending::FeedReview { feed, keys: k, .. } if feed == name && k.iter().any(|x| keys.contains(x)))) {
            return Err("The agent is already looking at it.".into());
        }
        let facts = {
            let data = self.monitoring.feeds.data_ref(name);
            data.alerts.iter().find(|a| a.key == keys[0]).map(|a| alerts::agent_facts(&feed, &data, a)).unwrap_or_default()
        };
        let window = format!("{FEED_PREFIX}{name}");
        self.monitoring.grid_out.push((window, json!({ "type": "agentReview", "keys": keys, "mode": if why { "why" } else { "check" }, "pending": true, "facts": facts })));
        let (batch, earlier) = self.agent_batch(&feed, &keys, true);
        let mut request = self.agent_request(&feed, batch);
        let question: String = args.get("question").and_then(Value::as_str).unwrap_or("").chars().take(2000).collect();
        request["review"] = json!({ "mode": if why { "why" } else { "check" }, "question": question, "thread": args.get("thread").cloned().unwrap_or(Value::Null) });
        self.exec_request(request, Pending::FeedReview { feed: name.to_string(), keys, earlier, why, started: Instant::now() })?;
        Ok(json!({ "pending": true }))
    }

    fn agent_reviewed(&mut self, name: &str, keys: &[String], earlier: &[(String, String)], why: bool, result: Result<Value, String>, webview: &WebView) {
        let window = format!("{FEED_PREFIX}{name}");
        let Some(feed) = self.monitoring.feeds.feed(name).cloned() else { return };
        let mode = if why { "why" } else { "check" };
        let (text, decisions) = match result {
            Ok(Value::Array(list)) => (None, list),
            Ok(other) => (other.get("answer").and_then(Value::as_str).map(String::from), Vec::new()),
            Err(error) => {
                self.monitoring.grid_out.push((window, json!({ "type": "agentReview", "keys": keys, "mode": mode, "ok": false, "error": error })));
                return;
            }
        };
        if !why {
            let now = monitor::now_secs();
            let (changed, actions) = alerts::apply_review(&feed, self.monitoring.feeds.data(name), keys, earlier, &decisions, now);
            for a in self.monitoring.feeds.data(name).alerts.iter_mut().filter(|a| changed.contains(&a.key)) {
                a.triaged = true;
                a.agent_sent_at = Some(now);
            }
            let count = actions.len();
            self.agent_applied(name, &changed, actions, now, webview);
            let ok = !decisions.is_empty();
            self.monitoring.grid_out.push((window, json!({ "type": "agentReview", "keys": keys, "mode": mode, "ok": ok, "changed": count, "error": if ok { Value::Null } else { json!("The agent answered without a decision. Try again.") } })));
            return;
        }
        self.monitoring.grid_out.push((window, json!({ "type": "agentReview", "keys": keys, "mode": mode, "ok": text.is_some(), "text": text, "error": if text.is_some() { Value::Null } else { json!("The agent gave no answer. Try again.") } })));
    }

    /// After an agent's decisions were applied: recorded for the team as the agent's, saved, and shown.
    fn agent_applied(&mut self, name: &str, changed: &[String], actions: Vec<(String, String, String, Option<i64>)>, now: i64, webview: &WebView) {
        let actions: Vec<Value> = actions
            .iter()
            .map(|(key, action, comment, until)| {
                let data = self.monitoring.feeds.data_ref(name);
                let a = data.alerts.iter().find(|a| &a.key == key).cloned().unwrap_or_default();
                action_record(name, &a, action, now, Some(comment), *until, true)
            })
            .collect();
        self.monitoring.feeds.data(name).agent_error = None;
        self.monitoring.feeds.save(name);
        self.record_actions(name, actions);
        self.push_monitors(webview);
        let message = self.feed_patch(name, changed, &[]);
        self.monitoring.grid_out.push((format!("{FEED_PREFIX}{name}"), message));
    }

    /// The monitoring agent's decisions applied - only to alerts it was sent, only at levels it may decide for, only
    /// where nobody has acted meanwhile - and each recorded for the team as the agent's, with its comment.
    fn agent_decided(&mut self, name: &str, keys: &[String], earlier: &[(String, String)], result: Result<Value, String>, webview: &WebView) {
        self.monitoring.feeds.agent_busy.remove(name);
        let Some(feed) = self.monitoring.feeds.feed(name).cloned() else { return };
        let window = format!("{FEED_PREFIX}{name}");
        let now = monitor::now_secs();
        let decisions = match result {
            Ok(Value::Array(list)) => list,
            Ok(_) => Vec::new(),
            Err(error) => {
                self.monitoring.feeds.data(name).agent_error = Some(error);
                self.agent_again_later(name, keys);
                self.monitoring.feeds.save(name);
                let message = self.feed_patch(name, &[], &[]);
                self.monitoring.grid_out.push((window, message));
                return;
            }
        };
        let (changed, actions) = alerts::apply_decisions(&feed, self.monitoring.feeds.data(name), keys, earlier, &decisions, now);
        let left_out: Vec<String> = keys.iter().filter(|k| !changed.contains(k)).cloned().collect();
        self.agent_again_later(name, &left_out);
        self.agent_applied(name, &changed, actions, now, webview);
        // More waiting: the next batch.
        self.run_agent(&feed);
    }

    /// The Windows notification for alerts that just arrived, in the mode their worst level has in Settings → Monitoring
    /// (or the feed's own), quiet hours applied. One notification per poll, however many arrived.
    fn announce_feed(&mut self, feed: &Feed, added: &[String]) {
        if self.fire_code_does_the_telling() {
            return;
        }
        let feed = &alerts::telling_feed(feed, &self.monitoring.settings);
        let now = monitor::now_secs();
        let added: std::collections::HashSet<&String> = added.iter().collect();
        // Only the alerts that arrived are copied out, never the feed's whole list.
        let (snoozed, fresh): (bool, Vec<Alert>) = {
            let data = self.monitoring.feeds.data_ref(&feed.name);
            (
                data.snooze_until.map(|u| u > now).unwrap_or(false),
                data.alerts.iter().filter(|a| added.contains(&a.key) && alerts::tells(feed, a, now)).cloned().collect(),
            )
        };
        if snoozed {
            return;
        }
        let fresh: Vec<&Alert> = fresh.iter().collect();
        let Some(worst) = fresh.iter().map(|a| a.level).max() else { return };
        let settings = &self.monitoring.settings;
        let mut mode = feed.mode.unwrap_or_else(|| settings.mode_from(worst, feed.notify_from));
        if let Some(window) = settings.quiet_hours.as_deref().and_then(monitor::parse_window) {
            if monitor::in_window(window, monitor::local_now().minutes) && !(worst == Level::Red && settings.quiet_lets_red_through) {
                mode = mode.min(Mode::Dashboard);
            }
        }
        if mode <= Mode::Dashboard {
            return;
        }
        let style = match mode {
            Mode::Silent => system::ToastStyle::Silent,
            Mode::Toast => system::ToastStyle::Normal,
            Mode::Urgent => system::ToastStyle::Urgent,
            _ => system::ToastStyle::Alarm,
        };
        let title = feed.shown_title();
        let (head, body) = if fresh.len() == 1 {
            let a = fresh[0];
            (format!("{title}: {}", a.title), format!("{}{}", a.severity.to_uppercase(), if a.source.is_empty() { String::new() } else { format!(" · {}", a.source) }))
        } else {
            (format!("{title}: {} new alerts", fresh.len()), fresh.iter().take(3).map(|a| a.title.as_str()).collect::<Vec<_>>().join(" · "))
        };
        self.monitoring.feeds.announced.insert(feed.name.clone(), fresh.iter().map(|a| a.key.clone()).collect());
        let (proxy, name) = (self.proxy.clone(), format!("{FEED_PREFIX}{}", feed.name));
        // Nothing to acknowledge about information or a success.
        let buttons: &[(&str, &str)] = if worst.needs_attention() { &[("Open", "open"), ("Acknowledge", "ack"), ("Snooze 1 hour", "snooze60")] } else { &[("Open", "open"), ("Snooze 1 hour", "snooze60")] };
        let _ = system::notify_styled(&head, &body, Some("Alert feed"), &self.icon_file, buttons, style, move |action| {
            let _ = proxy.send_event(UserEvent::MonitorToast { name: name.clone(), action });
        });
        if mode >= Mode::Toast && !self.focused {
            self.monitoring.flash = true;
        }
        let data = self.monitoring.feeds.data(&feed.name);
        data.notified_at = Some(now);
        self.monitoring.feeds.save(&feed.name);
    }

    /// A feed's notification, clicked or one of its buttons.
    pub(crate) fn feed_toast(&mut self, feed: &str, action: Option<&str>, webview: &WebView) {
        match action {
            Some("ack") => {
                let keys = self.monitoring.feeds.announced.get(feed).cloned().unwrap_or_default();
                let _ = self.feed_op("ack", &json!({ "feed": feed, "keys": keys }), webview);
            }
            Some("snooze60") => {
                let _ = self.feed_op("feedSnooze", &json!({ "name": feed, "minutes": 60 }), webview);
            }
            _ => {
                self.monitoring.show_dashboard = true;
                self.monitoring.grid_open.push(format!("{FEED_PREFIX}{feed}"));
            }
        }
    }

    // ─── Views ───────────────────────────────────────────────────────────────

    /// The dashboard's tiles for alert feeds: level, open count, per-source counts, the newest alert.
    pub(crate) fn feeds_view(&self) -> Vec<Value> {
        let now = monitor::now_secs();
        self.monitoring
            .feeds
            .file
            .feeds
            .iter()
            .map(|feed| {
                let data = self.monitoring.feeds.data_ref(&feed.name);
                let mut sources: BTreeMap<String, (Level, usize, usize)> = BTreeMap::new();
                for a in &data.alerts {
                    let entry = sources.entry(a.source.clone()).or_insert((Level::Green, 0, 0));
                    entry.2 += 1;
                    if alert_state(a, now, feed.open_hours) == "open" {
                        entry.1 += 1;
                        entry.0 = entry.0.max(a.level);
                    }
                }
                let brief = |a: &alerts::Alert| json!({ "key": a.key, "title": a.title, "at": a.at, "severity": a.severity, "source": a.source, "level": a.level });
                json!({
                    "kind": "feed",
                    "name": feed.name,
                    "title": feed.shown_title(),
                    "feed": feed,
                    "level": if !feed.enabled || data.paused { Level::Grey } else { data.level(feed, now) },
                    "openAlerts": data.open(feed, now),
                    "total": data.alerts.len(),
                    "sources": sources.into_iter().map(|(source, (level, open, total))| json!({ "source": source, "level": level, "open": open, "total": total })).collect::<Vec<_>>(),
                    "lastPoll": data.last_poll,
                    "error": data.last_error,
                    "skipped": data.skipped,
                    "paused": data.paused || !feed.enabled,
                    "snoozeUntil": data.snooze_until.filter(|u| *u > now),
                    "polling": self.monitoring.feeds.polling.contains(&feed.name),
                    "newest": data.newest_shown().map(brief),
                    "worst": data.worst_open(feed, now).map(brief),
                })
            })
            .collect()
    }

    /// Alert feeds now red or amber, not paused or snoozed - for the title bar's count beside the monitors'.
    pub(crate) fn feed_alert_count(&self, now: i64) -> usize {
        let feeds = &self.monitoring.feeds;
        feeds
            .file
            .feeds
            .iter()
            .filter(|feed| feed.enabled)
            .filter(|feed| {
                let data = feeds.data_ref(&feed.name);
                !data.paused && !data.snooze_until.map(|u| u > now).unwrap_or(false) && data.level(feed, now) >= Level::Amber
            })
            .count()
    }

    /// For Fire Code's setup export: every feed's settings and the groups kept on this computer.
    pub(crate) fn feeds_export(&self) -> Option<Value> {
        let file = &self.monitoring.feeds.file;
        let groups: Vec<&Group> = file.groups.iter().filter(|g| !g.shared).collect();
        if file.feeds.is_empty() && groups.is_empty() {
            return None;
        }
        Some(json!({ "feeds": file.feeds, "groups": groups }))
    }

    /// From a setup file: feeds and groups whose name (id) is not here yet. Nothing already here is replaced.
    pub(crate) fn feeds_import(&mut self, value: &Value) -> Result<(usize, usize), String> {
        let incoming: alerts::FeedsFile = serde_json::from_value(value.clone()).map_err(|e| format!("could not be read ({e})"))?;
        let file = &mut self.monitoring.feeds.file;
        let mut feeds = 0;
        for feed in incoming.feeds {
            if feed.problem().is_some() || file.feeds.iter().any(|f| f.name == feed.name) {
                continue;
            }
            file.feeds.push(feed);
            feeds += 1;
        }
        let mut groups = 0;
        for group in incoming.groups.into_iter().filter(|g| !g.shared) {
            if group.name.trim().is_empty() || file.groups.iter().any(|g| g.id == group.id) {
                continue;
            }
            file.groups.push(group);
            groups += 1;
        }
        if feeds + groups > 0 {
            self.monitoring.feeds.store.save_feeds(&self.monitoring.feeds.file)?;
        }
        Ok((feeds, groups))
    }

    /// The team's shared feeds for "Add from the team…": who shared each, when, and whether it is here already.
    pub(crate) fn team_feeds_view(&self) -> Value {
        json!(self
            .monitoring
            .feeds
            .team_feeds
            .iter()
            .map(|f| {
                let name = f.get("name").and_then(Value::as_str).unwrap_or("");
                json!({ "name": name, "title": f.get("title"), "index": f.get("index"), "by": f.get("by"), "at": f.get("at"), "agent": f.get("agent").and_then(|g| g.get("prompt")).and_then(Value::as_str).map(|p| !p.trim().is_empty() && p != crate::alerts::DEFAULT_AGENT_PROMPT).unwrap_or(false), "here": self.monitoring.feeds.feed(name).is_some() })
            })
            .collect::<Vec<_>>())
    }

    pub(crate) fn groups_view(&self) -> Value {
        json!(self.monitoring.feeds.file.groups)
    }

    /// Everything a feed's window shows: its alerts (without their HTML, which the frame loads), each with its state and
    /// the skill that explains it.
    pub(crate) fn feed_message(&mut self, name: &str) -> Value {
        let now = monitor::now_secs();
        let Some(feed) = self.monitoring.feeds.feed(name).cloned() else { return json!({ "type": "feedData", "missing": true, "name": name }) };
        let _ = self.monitoring.feeds.data(name);
        let data = self.monitoring.feeds.data_ref(name);
        let known = &self.monitoring.feeds.known_skills;
        let alerts: Vec<Value> = data.alerts.iter().map(|a| alert_view(&feed, a, now, known)).collect();
        json!({
            "type": "feedData",
            "feed": feed,
            "title": feed.shown_title(),
            "level": data.level(&feed, now),
            "alerts": alerts,
            "lastPoll": data.last_poll,
            "error": data.last_error,
            "skipped": data.skipped,
            "paused": data.paused,
            "snoozeUntil": data.snooze_until.filter(|u| *u > now),
            "now": now,
            "groups": self.monitoring.feeds.file.groups.iter().filter(|g| g.members.iter().any(|m| m == &format!("f:{name}"))).map(|g| g.name.clone()).collect::<Vec<_>>(),
            "codebases": self.state.projects.iter().map(|p| json!({ "id": self.state.shared_id(&p.id), "name": p.name })).collect::<Vec<_>>(),
            "actionsError": data.actions_error,
            "agentError": data.agent_error,
            "teamShared": self.team_ready().is_ok(),
            "appearance": { "theme": self.state.settings.theme, "accent": self.state.settings.accent },
            "region": crate::system::home_region(),
        })
    }

    /// What changed since the window was last told, never the whole list (asked for: a feed with 10,000 alerts a day):
    /// these alerts as they are now, the keys of those no longer kept, and the feed's own state.
    pub(crate) fn feed_patch(&mut self, name: &str, keys: &[String], removed: &[String]) -> Value {
        let now = monitor::now_secs();
        let Some(feed) = self.monitoring.feeds.feed(name).cloned() else { return json!({ "type": "feedData", "missing": true, "name": name }) };
        let _ = self.monitoring.feeds.data(name);
        let wanted: std::collections::HashSet<&String> = keys.iter().collect();
        let data = self.monitoring.feeds.data_ref(name);
        let known = &self.monitoring.feeds.known_skills;
        let alerts: Vec<Value> = data.alerts.iter().filter(|a| wanted.contains(&a.key)).map(|a| alert_view(&feed, a, now, known)).collect();
        json!({
            "type": "feedPatch",
            "alerts": alerts,
            "removed": removed,
            "level": data.level(&feed, now),
            "lastPoll": data.last_poll,
            "error": data.last_error,
            "skipped": data.skipped,
            "paused": data.paused,
            "snoozeUntil": data.snooze_until.filter(|u| *u > now),
            "now": now,
            "actionsError": data.actions_error,
            "agentError": data.agent_error,
            "teamShared": self.team_ready().is_ok(),
        })
    }

    /// Asks the executor which of the skills this feed's alerts name exist, so the window says "no skill" truthfully.
    fn check_skills(&mut self, name: &str) {
        let Some(feed) = self.monitoring.feeds.feed(name).cloned() else { return };
        let _ = self.monitoring.feeds.data(name);
        let data = self.monitoring.feeds.data_ref(name);
        let mut names: Vec<String> = data.alerts.iter().filter_map(|a| feed.skill_for(a)).collect();
        names.sort();
        names.dedup();
        if names.is_empty() {
            return;
        }
        let _ = self.exec_request(json!({ "kind": "skillCheck", "names": names }), Pending::SkillCheck { feed: name.to_string(), names, started: Instant::now() });
    }

    // ─── Operations ──────────────────────────────────────────────────────────

    /// What the dashboard and a feed's window may do with feeds, alerts and groups.
    pub(crate) fn feed_op(&mut self, op: &str, args: &Value, webview: &WebView) -> Result<Value, String> {
        let now = monitor::now_secs();
        let feed_name = || args.get("feed").or_else(|| args.get("name")).and_then(Value::as_str).map(String::from).ok_or_else(|| "Name the alert feed.".to_string());
        let result = match op {
            "feedSave" => {
                let mut feed: Feed = serde_json::from_value(args.get("feed").cloned().unwrap_or(Value::Null)).map_err(|e| format!("The feed's settings could not be read: {e}"))?;
                feed.name = feed.name.trim().to_string();
                feed.index = feed.index.trim().to_string();
                feed.severity_map = feed.severity_map.into_iter().map(|(k, v)| (k.trim().to_ascii_lowercase(), v)).filter(|(k, _)| !k.is_empty()).collect();
                feed.source_skills.retain(|k, v| !k.trim().is_empty() && !v.trim().is_empty());
                // The codebase as Fire Code knows it, so the setup shared with it names the same one.
                if !feed.codebase.is_empty() {
                    feed.codebase = self.state.shared_id(&feed.codebase);
                }
                if let Some(problem) = feed.problem() {
                    return Err(problem);
                }
                let creating = args.get("create") == Some(&Value::Bool(true));
                let file = &mut self.monitoring.feeds.file;
                match file.feeds.iter_mut().find(|f| f.name == feed.name) {
                    Some(_) if creating => return Err(format!("There is already a feed called \"{}\".", feed.name)),
                    Some(existing) => {
                        // Sharing changes only through "Share with the team…" - the dialog does not carry it.
                        feed.shared = existing.shared;
                        let agent_now_on = feed.agent.enabled && !existing.agent.enabled;
                        // Read from somewhere else now: what was read before no longer says where to read from.
                        let moved = existing.store_id != feed.store_id || existing.index != feed.index || existing.query != feed.query || existing.time_field != feed.time_field;
                        *existing = feed.clone();
                        if agent_now_on {
                            // Switched on now: it decides about what arrives from here on, not what is already there.
                            self.monitoring.feeds.data(&feed.name).agent_since = Some(now);
                            self.monitoring.feeds.save(&feed.name);
                        }
                        if moved {
                            let data = self.monitoring.feeds.data(&feed.name);
                            data.cursor = None;
                            data.polled_once = false;
                            self.monitoring.feeds.save(&feed.name);
                        }
                    }
                    None => file.feeds.push(feed.clone()),
                }
                self.monitoring.feeds.store.save_feeds(&self.monitoring.feeds.file)?;
                if feed.agent.enabled && self.monitoring.feeds.data(&feed.name).agent_since.is_none() {
                    self.monitoring.feeds.data(&feed.name).agent_since = Some(now);
                    self.monitoring.feeds.save(&feed.name);
                }
                self.monitoring.feeds.last_poll.remove(&feed.name);
                if feed.shared {
                    self.share_feed(&feed);
                }
                Ok(json!({ "name": feed.name }))
            }
            "feedDelete" => {
                let name = feed_name()?;
                let file = &mut self.monitoring.feeds.file;
                file.feeds.retain(|f| f.name != name);
                let member = format!("f:{name}");
                for g in &mut file.groups {
                    g.members.retain(|m| m != &member);
                }
                self.monitoring.feeds.store.save_feeds(&self.monitoring.feeds.file)?;
                self.monitoring.feeds.store.forget(&name);
                self.monitoring.feeds.data.remove(&name);
                Ok(json!({ "deleted": name }))
            }
            // The tools a feed's monitoring agent could be given, from the executor's own registry, marked where a
            // scheduled job may already use them.
            "feedAgentTools" => {
                self.exec_request(json!({ "kind": "agentTools" }), Pending::AgentTools { started: Instant::now() })?;
                Ok(json!({ "pending": true }))
            }
            "feedTest" => {
                let feed: Feed = serde_json::from_value(args.get("feed").cloned().unwrap_or(Value::Null)).map_err(|e| format!("The feed's settings could not be read: {e}"))?;
                if feed.store_id.trim().is_empty() || feed.index.trim().is_empty() {
                    return Err("Choose the connection and name the index first.".into());
                }
                self.exec_request(json!({ "kind": "alertFeed", "op": "test", "storeId": feed.store_id, "args": feed.spec() }), Pending::FeedTest { started: Instant::now() })?;
                Ok(json!({ "pending": true }))
            }
            "feedPoll" => {
                let name = feed_name()?;
                let feed = self.monitoring.feeds.feed(&name).cloned().ok_or("No such alert feed.")?;
                if !self.monitoring.feeds.polling.contains(&name) {
                    self.poll_feed(&feed, now, webview);
                }
                Ok(json!({ "polling": true }))
            }
            "feedPause" | "feedResume" => {
                let name = feed_name()?;
                self.monitoring.feeds.data(&name).paused = op == "feedPause";
                self.monitoring.feeds.save(&name);
                Ok(json!({}))
            }
            "feedSnooze" => {
                let name = feed_name()?;
                let end = snooze_end(args, now)?;
                self.monitoring.feeds.data(&name).snooze_until = end;
                self.monitoring.feeds.save(&name);
                Ok(json!({ "until": end }))
            }
            "feedOpen" => {
                let name = feed_name()?;
                if self.monitoring.feeds.feed(&name).is_none() {
                    return Err("No such alert feed.".into());
                }
                let window = format!("{FEED_PREFIX}{name}");
                if let Some(source) = args.get("source").and_then(Value::as_str) {
                    self.monitoring.open_sheet.insert(window.clone(), json!({ "source": source }));
                    self.monitoring.grid_out.push((window.clone(), json!({ "type": "filterSource", "source": source })));
                }
                self.monitoring.grid_open.push(window);
                Ok(json!({}))
            }
            "ack" | "unack" | "dismiss" | "restore" | "snooze" | "unsnooze" | "seen" | "hide" | "unhide" => {
                let name = feed_name()?;
                let keys = keys_of(args);
                if keys.is_empty() {
                    return Err("Choose the alerts first.".into());
                }
                let until = match op {
                    "snooze" => Some(snooze_end(args, now)?.ok_or("Choose how long to snooze.")?),
                    "ack" => args.get("minutes").and_then(Value::as_u64).filter(|m| *m > 0).map(|m| now + m.min(30 * 1440) as i64 * 60),
                    _ => None,
                };
                let comment = args.get("comment").and_then(Value::as_str).map(|c| c.chars().take(2000).collect::<String>());
                let data = self.monitoring.feeds.data(&name);
                let mut changed = 0;
                let mut actions: Vec<Value> = Vec::new();
                let wanted: std::collections::HashSet<&String> = keys.iter().collect();
                for a in data.alerts.iter_mut().filter(|a| wanted.contains(&a.key)) {
                    // Only problems are acknowledged or snoozed: information and all-clear wait for nobody.
                    if matches!(op, "ack" | "snooze") && !a.level.needs_attention() {
                        continue;
                    }
                    match op {
                        "ack" => {
                            a.acked_at = Some(now);
                            a.acked_until = until;
                        }
                        "unack" => {
                            a.acked_at = None;
                            a.acked_until = None;
                        }
                        "dismiss" => a.dismissed = true,
                        "restore" => {
                            a.dismissed = false;
                            a.acked_at = None;
                            a.acked_until = None;
                            a.snoozed_until = None;
                        }
                        "snooze" => a.snoozed_until = until,
                        "unsnooze" => a.snoozed_until = None,
                        "hide" => a.hidden = true,
                        "unhide" => a.hidden = false,
                        _ => a.seen = true,
                    }
                    if let Some(action) = action_word(op) {
                        actions.push(action_record(&name, a, action, now, comment.as_deref(), until, false));
                    }
                    changed += 1;
                }
                self.monitoring.feeds.save(&name);
                // The team sees who looked: every acknowledgement, snooze, dismissal and their undoing, with the comment.
                self.record_actions(&name, actions);
                Ok(json!({ "changed": changed, "patch": keys }))
            }
            "explain" => {
                let name = feed_name()?;
                let key = args.get("key").and_then(Value::as_str).ok_or("Choose an alert.")?.to_string();
                let feed = self.monitoring.feeds.feed(&name).cloned().ok_or("No such alert feed.")?;
                let alert = self.monitoring.feeds.data(&name).alerts.iter().find(|a| a.key == key).cloned().ok_or("That alert is no longer kept.")?;
                let window = format!("{FEED_PREFIX}{name}");
                let Some(skill) = feed.skill_for(&alert) else {
                    // The user's rule: with no skill, say so - nothing is asked of a model.
                    self.monitoring.grid_out.push((window, json!({ "type": "explanation", "key": key, "ok": true, "noSkill": true, "text": "There is no skill associated with this alert, so it cannot be explained the way your team handles it. Right-click it and choose **Create a skill for alerts like this…** to write one with the agent." })));
                    return Ok(json!({ "noSkill": true }));
                };
                let context = json!({
                    "kind": "feedAlert", "feed": feed.shown_title(), "skill": skill,
                    "alert": { "title": alert.title, "severity": alert.severity, "level": alert.level.meaning(), "source": alert.source, "at": iso(alert.at), "text": alerts::full_text(&self.monitoring.feeds.store.root, &name, &alert).chars().take(12_000).collect::<String>(), "fields": alert.fields },
                });
                self.exec_request(json!({ "kind": "explain", "context": context }), Pending::FeedExplain { feed: name, key: key.clone(), started: Instant::now() })?;
                Ok(json!({ "pending": true }))
            }
            "agentReview" => {
                let name = feed_name()?;
                self.agent_review(&name, args)
            }
            "repair" => {
                let name = feed_name()?;
                let key = args.get("key").and_then(Value::as_str).ok_or("Choose an alert.")?.to_string();
                if !self.monitoring.feeds.data(&name).alerts.iter().any(|a| a.key == key) {
                    return Err("That alert is no longer kept.".into());
                }
                let recorded = std::fs::read_to_string(alerts::html_path(&self.monitoring.feeds.store.root, &name, &key)).map_err(|_| "This alert has no recorded message to repair.".to_string())?;
                let problem = args.get("problem").and_then(Value::as_str).unwrap_or("").chars().take(1000).collect::<String>();
                self.exec_request(json!({ "kind": "repairHtml", "html": recorded, "problem": problem }), Pending::FeedRepair { feed: name, key: key.clone(), started: Instant::now() })?;
                Ok(json!({ "pending": true }))
            }
            "past" => {
                let name = feed_name()?;
                let feed = self.monitoring.feeds.feed(&name).cloned().ok_or("No such alert feed.")?;
                let key = args.get("key").and_then(Value::as_str).ok_or("Choose an alert.")?.to_string();
                let alert = self.monitoring.feeds.data(&name).alerts.iter().find(|a| a.key == key).cloned().ok_or("That alert is no longer kept.")?;
                // Asked of the feed's own index: every alert is there already.
                let mut spec = feed.spec();
                let text = alerts::full_text(&self.monitoring.feeds.store.root, &name, &alert).chars().take(1500).collect::<String>();
                spec["alert"] = json!({ "id": alert.doc, "at": alert.at, "title": alert.title, "source": alert.source, "severity": alert.severity, "sameKey": alert.same_key, "text": text });
                self.exec_request(json!({ "kind": "alertFeed", "op": "past", "storeId": feed.store_id, "args": spec }), Pending::FeedPast { feed: name, key, started: Instant::now() })?;
                Ok(json!({ "pending": true }))
            }
            "search" => {
                let name = feed_name()?;
                let feed = self.monitoring.feeds.feed(&name).cloned().ok_or("No such alert feed.")?;
                let mut spec = feed.spec();
                spec["feed"] = json!(name);
                spec["filters"] = args.get("filters").cloned().unwrap_or_else(|| json!({}));
                if let Ok((store, index)) = self.team_ready() {
                    spec["team"] = json!({ "storeId": store, "index": index });
                }
                self.exec_request(json!({ "kind": "alertFeed", "op": "search", "storeId": feed.store_id, "args": spec }), Pending::FeedSearch { feed: name, started: Instant::now() })?;
                Ok(json!({ "pending": true }))
            }
            "feedsShare" => {
                // By selection (asked for): the ticked feeds are shared, the unticked ones that were shared are taken back.
                self.team_ready()?;
                let names: std::collections::HashSet<String> = args.get("names").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).map(String::from).collect()).unwrap_or_default();
                let mut shared = 0;
                // Only what this computer had shared is taken back - a colleague's feed added here is theirs to withdraw.
                let mut taken_back: Vec<String> = Vec::new();
                for feed in self.monitoring.feeds.file.feeds.iter_mut() {
                    let wanted = names.contains(&feed.name);
                    if !wanted && !feed.shared {
                        continue;
                    }
                    let was = feed.shared;
                    feed.shared = wanted;
                    if wanted {
                        shared += 1;
                    } else if was {
                        taken_back.push(feed.name.clone());
                    }
                }
                self.monitoring.feeds.store.save_feeds(&self.monitoring.feeds.file)?;
                for feed in self.monitoring.feeds.file.feeds.clone() {
                    if feed.shared {
                        self.share_feed(&feed);
                    }
                }
                let count = taken_back.len();
                for name in taken_back {
                    let _ = self.store_request("removeFeed", json!({ "name": name }), Pending::TeamFeedWrite { started: Instant::now() });
                }
                Ok(json!({ "shared": shared, "takenBack": count }))
            }
            "feedsAddTeam" => {
                // Colleagues' shared feeds, added here with this person's own connection (connections are personal).
                let store = args.get("storeId").and_then(Value::as_str).filter(|s| !s.is_empty()).ok_or("Choose the OpenSearch connection the alerts are in.")?.to_string();
                let names: Vec<String> = args.get("names").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).map(String::from).collect()).unwrap_or_default();
                if names.is_empty() {
                    return Err("Tick the feeds to add.".into());
                }
                let mut added = Vec::new();
                let mut skipped = Vec::new();
                for name in names {
                    if self.monitoring.feeds.feed(&name).is_some() {
                        skipped.push(name);
                        continue;
                    }
                    let Some(shared) = self.monitoring.feeds.team_feeds.iter().find(|f| f.get("name").and_then(Value::as_str) == Some(name.as_str())).cloned() else { continue };
                    let mut feed: Feed = serde_json::from_value(shared).map_err(|e| format!("The shared feed {name} could not be read: {e}"))?;
                    feed.store_id = store.clone();
                    feed.shared = false;
                    feed.enabled = true;
                    feed.codebase = String::new();
                    feed.agent.enabled = false;
                    feed.agent.profile_id = String::new();
                    if let Some(problem) = feed.problem() {
                        return Err(format!("{name}: {problem}"));
                    }
                    self.monitoring.feeds.file.feeds.push(feed);
                    added.push(name);
                }
                self.monitoring.feeds.store.save_feeds(&self.monitoring.feeds.file)?;
                Ok(json!({ "added": added, "skipped": skipped }))
            }
            "unrepair" => {
                let name = feed_name()?;
                let key = args.get("key").and_then(Value::as_str).ok_or("Choose an alert.")?.to_string();
                let _ = std::fs::remove_file(alerts::repaired_path(&self.monitoring.feeds.store.root, &name, &key));
                let data = self.monitoring.feeds.data(&name);
                if let Some(a) = data.alerts.iter_mut().find(|a| a.key == key) {
                    a.repaired = false;
                    a.repair_missing.clear();
                }
                self.monitoring.feeds.save(&name);
                Ok(json!({ "changed": 1, "patch": [key] }))
            }
            "chat" | "createSkill" => {
                let name = feed_name()?;
                let key = args.get("key").and_then(Value::as_str).ok_or("Choose an alert.")?.to_string();
                let mut feed = self.monitoring.feeds.feed(&name).cloned().ok_or("No such alert feed.")?;
                let alert = self.monitoring.feeds.data(&name).alerts.iter().find(|a| a.key == key).cloned().ok_or("That alert is no longer kept.")?;
                // The codebase asked for, else the feed's own (set in its settings), else the first.
                let codebase = args.get("codebase").and_then(Value::as_str).filter(|c| !c.is_empty()).map(String::from).or_else(|| Some(feed.codebase.clone()).filter(|c| !c.is_empty()));
                let project = codebase.as_deref().and_then(|id| self.state.shared_project(id)).or_else(|| self.state.projects.first()).cloned().ok_or("Add a codebase first: a chat runs in one.")?;
                let facts = [
                    format!("Feed: {} (index {})", feed.shown_title(), feed.index),
                    format!("Alert: {}", alert.title),
                    format!("Severity: {}", alert.severity),
                    if alert.source.is_empty() { String::new() } else { format!("Source: {}", alert.source) },
                    format!("Time: {}", iso(alert.at)),
                    if alert.fields.is_empty() { String::new() } else { format!("Fields: {}", alert.fields.iter().map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>().join(", ")) },
                    String::new(),
                    "What the alert says:".into(),
                    alerts::full_text(&self.monitoring.feeds.store.root, &name, &alert).chars().take(6000).collect(),
                ]
                .join("\n");
                let (chat_name, text) = if op == "chat" {
                    let instruction = match feed.skill_for(&alert) {
                        Some(skill) => format!("Read the skill \"{skill}\" first and use it to explain this alert and what to do about it."),
                        None => "There is no skill associated with this alert. Say that first, then tell me what you can from the alert itself - and offer to write a skill for alerts like it.".to_string(),
                    };
                    (format!("Alert: {}", alert.title), format!("Help me with this alert from Fire Code's alert feeds. {instruction}\n\n```\n{facts}\n```"))
                } else {
                    let skill = alerts::skill_name_for(&feed, &alert);
                    // Linked now, so the next alert from this source finds it as soon as the agent has written it.
                    if alert.source.trim().is_empty() {
                        if feed.skill.is_none() {
                            feed.skill = Some(skill.clone());
                        }
                    } else if !feed.source_skills.keys().any(|k| k.eq_ignore_ascii_case(&alert.source)) {
                        feed.source_skills.insert(alert.source.clone(), skill.clone());
                    }
                    if let Some(existing) = self.monitoring.feeds.file.feeds.iter_mut().find(|f| f.name == feed.name) {
                        *existing = feed.clone();
                    }
                    self.monitoring.feeds.store.save_feeds(&self.monitoring.feeds.file)?;
                    self.monitoring.feeds.known_skills.remove(&skill);
                    let scope = if alert.source.trim().is_empty() { format!("the alerts of the feed \"{}\"", feed.shown_title()) } else { format!("alerts from the source \"{}\"", alert.source) };
                    (
                        format!("Skill: {skill}"),
                        format!(
                            "Write a skill with write_skill named exactly \"{skill}\" that explains {scope} - Fire Code's alert feeds use it to explain these alerts and it is already linked to them. \
                             Cover: what such an alert means, how to confirm it, what to do about it step by step, and who to contact or escalate to. \
                             Ask me (ask_user_form) for what you cannot find out yourself - our runbooks, systems and contacts - rather than guessing. \
                             Here is one of these alerts:\n\n```\n{facts}\n```"
                        ),
                    )
                };
                let chat = self.new_chat(&project.id, None, Some(chat_name.chars().take(48).collect()), webview).ok_or("The chat could not be opened.")?;
                self.monitoring.shell_out.push(json!({ "type": "prefillChat", "id": chat, "text": text }));
                Ok(json!({ "chat": chat, "codebase": project.name }))
            }
            "groupSave" => {
                let mut group: Group = serde_json::from_value(args.get("group").cloned().unwrap_or(Value::Null)).map_err(|e| format!("The group could not be read: {e}"))?;
                group.name = group.name.trim().to_string();
                if group.name.is_empty() {
                    return Err("Name the group.".into());
                }
                if group.id.is_empty() {
                    group.id = format!("g{}", now.to_string() + &format!("{:04}", self.monitoring.next_id % 10_000));
                    self.monitoring.next_id += 1;
                }
                group.members.dedup();
                group.parent = group.parent.filter(|p| !p.trim().is_empty());
                if let Some(parent) = &group.parent {
                    if let Some(problem) = alerts::group_parent_problem(&self.monitoring.feeds.file.groups, &group.id, parent) {
                        return Err(problem);
                    }
                }
                let was_shared = self.monitoring.feeds.file.groups.iter().any(|g| g.id == group.id && g.shared);
                if group.shared {
                    self.team_ready().map_err(|e| format!("Sharing a group with the team uses the team's history index: {e}"))?;
                }
                let file = &mut self.monitoring.feeds.file;
                match file.groups.iter_mut().find(|g| g.id == group.id) {
                    Some(existing) => *existing = group.clone(),
                    None => file.groups.push(group.clone()),
                }
                self.monitoring.feeds.store.save_feeds(&self.monitoring.feeds.file)?;
                self.share_group(&group, was_shared);
                Ok(json!({ "id": group.id }))
            }
            "groupDelete" => {
                let id = args.get("id").and_then(Value::as_str).ok_or("Choose the group.")?.to_string();
                let shared = self.monitoring.feeds.file.groups.iter().any(|g| g.id == id && g.shared);
                // The groups inside it are kept: they move up to where it was.
                let up = alerts::group_parent(&self.monitoring.feeds.file.groups, &id).map(String::from);
                let mut moved = Vec::new();
                for g in &mut self.monitoring.feeds.file.groups {
                    if g.parent.as_deref() == Some(id.as_str()) {
                        g.parent = up.clone();
                        moved.push(g.clone());
                    }
                }
                self.monitoring.feeds.file.groups.retain(|g| g.id != id);
                self.monitoring.feeds.store.save_feeds(&self.monitoring.feeds.file)?;
                if shared {
                    let _ = self.store_request("removeGroup", json!({ "id": id }), Pending::GroupWrite { started: Instant::now() });
                }
                for g in moved.iter().filter(|g| g.shared) {
                    self.share_group(g, true);
                }
                Ok(json!({ "movedUp": moved.len() }))
            }
            "groupAssign" => {
                // A monitor (`m:<name>`) or feed (`f:<name>`) put in one group, or taken out of all of them.
                let member = args.get("member").and_then(Value::as_str).ok_or("Name what to move.")?.to_string();
                let target = args.get("group").and_then(Value::as_str).map(String::from);
                let mut touched = Vec::new();
                for g in &mut self.monitoring.feeds.file.groups {
                    let before = g.members.len();
                    if target.as_deref() == Some(g.id.as_str()) {
                        if !g.members.contains(&member) {
                            g.members.push(member.clone());
                            touched.push(g.clone());
                        }
                    } else if args.get("keepOthers") != Some(&Value::Bool(true)) {
                        g.members.retain(|m| m != &member);
                        if g.members.len() != before {
                            touched.push(g.clone());
                        }
                    }
                }
                self.monitoring.feeds.store.save_feeds(&self.monitoring.feeds.file)?;
                for g in touched.iter().filter(|g| g.shared) {
                    self.share_group(g, true);
                }
                Ok(json!({}))
            }
            other => Err(format!("\"{other}\" is not something alert feeds do.")),
        };
        if let Ok(done) = &result {
            // "seen" changes nothing the dashboard shows; everything else may.
            if op != "seen" {
                self.push_monitors(webview);
            }
            if let Ok(name) = feed_name() {
                let message = match done.get("patch").and_then(Value::as_array) {
                    Some(keys) => {
                        let keys: Vec<String> = keys.iter().filter_map(Value::as_str).map(String::from).collect();
                        self.feed_patch(&name, &keys, &[])
                    }
                    None if matches!(op, "explain" | "repair" | "past" | "search" | "chat" | "createSkill" | "feedOpen" | "feedsShare" | "feedsAddTeam") => Value::Null,
                    None => self.feed_message(&name),
                };
                if !message.is_null() {
                    self.monitoring.grid_out.push((format!("{FEED_PREFIX}{name}"), message));
                }
            }
        }
        result
    }

    /// Every feed as the alert tools need it: name, title, connection, the read settings, and the meanings cache.
    pub fn feed_infos(&self) -> Vec<Value> {
        self.monitoring.feeds.file.feeds.iter()
            .map(|f| json!({ "name": f.name, "title": f.shown_title(), "storeId": f.store_id, "spec": f.spec(), "meaningsStore": if f.meanings { f.meanings_store.trim() } else { "" } }))
            .collect()
    }

    /// What chats' alert tools ask of Fire Code (`alertFeeds`, `alertDescribe`, `alertAct`). Acting is the user's own act -
    /// `alert_action` always asks, with the alerts shown - so it is recorded as theirs.
    pub fn alert_tool_op(&mut self, op: &str, args: &Value, webview: &WebView) -> Result<Value, String> {
        match op {
            "alertFeeds" => {
                let team = self.team_ready().ok().map(|(store, index)| json!({ "storeId": store, "index": index }));
                Ok(json!({ "feeds": self.feed_infos(), "team": team }))
            }
            "alertsNow" => self.alerts_now(args),
            "alertDescribe" | "alertAct" => {
                let name = args.get("feed").and_then(Value::as_str).ok_or("Name the feed (\"feed\").")?.to_string();
                let feed = self.monitoring.feeds.feed(&name).cloned().or_else(|| self.monitoring.feeds.file.feeds.iter().find(|f| f.shown_title().eq_ignore_ascii_case(&name)).cloned()).ok_or_else(|| format!("No alert feed called \"{name}\"."))?;
                let docs: Vec<String> = args.get("docs").and_then(Value::as_array).map(|l| l.iter().filter_map(Value::as_str).map(String::from).collect()).unwrap_or_default();
                let data = self.monitoring.feeds.data_ref(&feed.name);
                let found: Vec<&Alert> = data.alerts.iter().filter(|a| docs.iter().any(|d| d == &a.doc || d == &a.key)).collect();
                if op == "alertDescribe" {
                    let shown: Vec<Value> = found.iter().map(|a| json!({ "doc": a.doc, "key": a.key, "title": a.title, "source": a.source, "severity": a.severity, "at": a.at })).collect();
                    return Ok(json!({ "alerts": shown }));
                }
                let keys: Vec<String> = found.iter().map(|a| a.key.clone()).collect();
                let missing: Vec<String> = docs.iter().filter(|d| !found.iter().any(|a| &&a.doc == d || &&a.key == d)).cloned().collect();
                if keys.is_empty() {
                    return Err(format!("None of those alerts are kept by Fire Code for \"{}\".", feed.shown_title()));
                }
                let action = match args.get("action").and_then(Value::as_str).unwrap_or("") {
                    "ack" | "acknowledge" => "ack",
                    "unack" | "unacknowledge" => "unack",
                    "snooze" => "snooze",
                    "unsnooze" => "unsnooze",
                    "dismiss" => "dismiss",
                    "restore" => "restore",
                    other => return Err(format!("\"{other}\" is not an action: ack, unack, snooze, unsnooze, dismiss or restore.")),
                };
                let mut inner = json!({ "feed": feed.name, "keys": keys });
                if let Some(m) = args.get("minutes") {
                    inner["minutes"] = m.clone();
                }
                if let Some(c) = args.get("comment") {
                    inner["comment"] = c.clone();
                }
                let answer = self.feed_op(action, &inner, webview)?;
                let changed = answer.get("changed").cloned().unwrap_or(json!(0));
                let patch = self.feed_patch(&feed.name, &keys, &[]);
                self.monitoring.grid_out.push((format!("{FEED_PREFIX}{}", feed.name), patch));
                self.push_monitors(webview);
                Ok(json!({ "changed": changed, "missing": missing }))
            }
            _ => Err(format!("Unknown alert operation \"{op}\".")),
        }
    }

    /// The feeds and their alerts as the dashboard shows them, for a chat's or a scheduled report's `alerts_now`.
    fn alerts_now(&mut self, args: &Value) -> Result<Value, String> {
        let now = monitor::now_secs();
        let hours = args.get("hours").and_then(Value::as_f64).unwrap_or(24.0);
        let limit = args.get("limit").and_then(Value::as_u64).unwrap_or(50) as usize;
        let states: Vec<String> = args.get("states").and_then(Value::as_array).map(|l| l.iter().filter_map(Value::as_str).map(String::from).collect()).unwrap_or_default();
        let feeds: Vec<Feed> = match args.get("feed").and_then(Value::as_str) {
            None => self.monitoring.feeds.file.feeds.clone(),
            Some(name) => vec![self
                .monitoring
                .feeds
                .file
                .feeds
                .iter()
                .find(|f| f.name == name || f.shown_title().eq_ignore_ascii_case(name))
                .cloned()
                .ok_or_else(|| format!("No alert feed called \"{name}\". Feeds: {}.", self.monitoring.feeds.file.feeds.iter().map(|f| f.name.as_str()).collect::<Vec<_>>().join(", ")))?],
        };
        let out: Vec<Value> = feeds
            .iter()
            .map(|feed| {
                let _ = self.monitoring.feeds.data(&feed.name);
                alerts::alerts_now(feed, &self.monitoring.feeds.data_ref(&feed.name), now, hours, &states, limit)
            })
            .collect();
        Ok(json!({ "feeds": out }))
    }

    /// A shared feed's settings to the team's index - without the connections, which are each person's own.
    fn share_feed(&mut self, feed: &Feed) {
        let mut payload = serde_json::to_value(feed).unwrap_or(Value::Null);
        payload["storeId"] = json!("");
        // The meanings cache sends titles to an embedding endpoint: each person's own choice.
        payload["meanings"] = json!(false);
        payload["meaningsStore"] = json!("");
        payload["shared"] = json!(false);
        // Each person's own: their codebase, their provider - and whether an agent decides on their computer.
        payload["codebase"] = json!("");
        payload["agent"]["profileId"] = json!("");
        payload["agent"]["enabled"] = json!(false);
        // A tool grant is each person's decision, as a schedule's is: a shared feed never grants anybody a tool.
        payload["agent"]["tools"] = json!([]);
        payload["agent"]["toolsChosen"] = json!(false);
        if let Err(error) = self.store_request("saveFeed", json!({ "feed": payload }), Pending::TeamFeedWrite { started: Instant::now() }) {
            self.monitoring.feeds.groups_error = Some(format!("The feed was saved here but not shared: {error}"));
        }
    }

    /// A group saved here goes to the team's index when it is shared; one no longer shared is taken out of it.
    fn share_group(&mut self, group: &Group, was_shared: bool) {
        if group.shared {
            let payload = json!({ "id": group.id, "name": group.name, "color": group.color, "members": group.members });
            if let Err(error) = self.store_request("saveGroup", json!({ "group": payload }), Pending::GroupWrite { started: Instant::now() }) {
                self.monitoring.feeds.groups_error = Some(format!("The group was saved here but not shared: {error}"));
            }
        } else if was_shared {
            let _ = self.store_request("removeGroup", json!({ "id": group.id }), Pending::GroupWrite { started: Instant::now() });
        }
    }
}

/// A feed window's page asking: the same operations, for its own feed only.
pub fn feed_command(app: &mut App, feed: &str, body: &str, webview: &WebView) -> Option<Value> {
    let request: Value = serde_json::from_str(body).ok()?;
    let cmd = request.get("cmd").and_then(Value::as_str).unwrap_or("").to_string();
    let mut args: Map<String, Value> = request.as_object().cloned().unwrap_or_default();
    args.insert("feed".into(), Value::String(feed.to_string()));
    let args = Value::Object(args);
    match cmd.as_str() {
        "ready" => {
            let mut message = app.feed_message(feed);
            if let Some(sheet) = app.monitoring.open_sheet.remove(&format!("{FEED_PREFIX}{feed}")) {
                message["sheet"] = sheet;
            }
            app.check_skills(feed);
            Some(message)
        }
        "settings" => {
            app.monitoring.shell_out.push(json!({ "type": "editFeed", "name": feed }));
            None
        }
        "explain" => match app.feed_op("explain", &args, webview) {
            Ok(_) => None,
            Err(error) => Some(json!({ "type": "explanation", "key": args["key"], "ok": false, "error": error })),
        },
        "agentReview" => match app.feed_op("agentReview", &args, webview) {
            Ok(_) => None,
            Err(error) => Some(json!({ "type": "agentReview", "keys": keys_of(&args), "mode": args["mode"], "ok": false, "error": error })),
        },
        "search" => match app.feed_op("search", &args, webview) {
            Ok(_) => None,
            Err(error) => Some(json!({ "type": "searchResults", "ok": false, "error": error })),
        },
        "past" => match app.feed_op("past", &args, webview) {
            Ok(_) => None,
            Err(error) => Some(json!({ "type": "pastAlerts", "key": args["key"], "ok": false, "error": error })),
        },
        "repair" => match app.feed_op("repair", &args, webview) {
            Ok(_) => None,
            Err(error) => Some(json!({ "type": "repaired", "key": args["key"], "ok": false, "error": error })),
        },
        "unrepair" => match app.feed_op("unrepair", &args, webview) {
            Ok(_) => None,
            Err(error) => Some(json!({ "type": "notice", "level": "error", "text": error })),
        },
        "chat" | "createSkill" => Some(match app.feed_op(&cmd, &args, webview) {
            Ok(data) => json!({ "type": "chatStarted", "codebase": data["codebase"], "skill": cmd == "createSkill" }),
            Err(error) => json!({ "type": "notice", "level": "error", "text": error }),
        }),
        "ack" | "unack" | "dismiss" | "restore" | "snooze" | "unsnooze" | "seen" | "hide" | "unhide" | "feedPoll" | "feedPause" | "feedResume" | "feedSnooze" => match app.feed_op(&cmd, &args, webview) {
            // The refreshed feed reaches the window through `grid_out`.
            Ok(_) => None,
            Err(error) => Some(json!({ "type": "notice", "level": "error", "text": error })),
        },
        _ => None,
    }
}
