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
    history_pruned: HashMap<String, Instant>,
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
        let _ = alerts::ROOT.set(store.root.clone());
        FeedState {
            file: store.feeds(),
            writer: spawn_writer(store.clone()),
            team_feeds: Vec::new(),
            team_feeds_read: None,
            history_pruned: HashMap::new(),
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
        "repairMissing": a.repair_missing, "past": a.past,
        "state": alert_state(a, now, feed.open_hours),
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
        // Each feed's history loses the days past what it keeps, once a day.
        for feed in self.monitoring.feeds.file.feeds.clone().iter().filter(|f| f.enabled && f.history.enabled) {
            if self.monitoring.feeds.history_pruned.get(&feed.name).map(|t| t.elapsed() < Duration::from_secs(86_400)).unwrap_or(false) {
                continue;
            }
            self.monitoring.feeds.history_pruned.insert(feed.name.clone(), Instant::now());
            let request = json!({ "kind": "alertHistory", "op": "prune", "storeId": feed.history.store_id, "args": { "feed": feed.name, "keepDays": feed.history.keep_days } });
            let _ = self.exec_request(request, Pending::HistoryPrune { started: Instant::now() });
        }
    }

    fn poll_feed(&mut self, feed: &Feed, now: i64, webview: &WebView) {
        self.monitoring.feeds.last_poll.insert(feed.name.clone(), Instant::now());
        self.monitoring.feeds.more.remove(&feed.name);
        let cursor = self.monitoring.feeds.data(&feed.name).cursor;
        let after = cursor.unwrap_or((now - feed.first_hours.max(1) as i64 * 3600) * 1000);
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
            Pending::FeedHistory { feed, keys, .. } => {
                let window = format!("{FEED_PREFIX}{feed}");
                match result {
                    Ok(Value::Object(answers)) => {
                        let data = self.monitoring.feeds.data(&feed);
                        data.history_error = None;
                        let by_key: HashMap<&String, &String> = keys.iter().map(|(k, s)| (k, s)).collect();
                        let mut changed = Vec::new();
                        for a in data.alerts.iter_mut() {
                            if let Some(past) = by_key.get(&a.key).and_then(|s| answers.get(s.as_str())).and_then(|v| serde_json::from_value::<alerts::Past>(v.clone()).ok()) {
                                a.past = Some(past);
                                changed.push(a.key.clone());
                            }
                        }
                        self.monitoring.feeds.save(&feed);
                        let message = self.feed_patch(&feed, &changed, &[]);
                        self.monitoring.grid_out.push((window, message));
                    }
                    Ok(_) => {}
                    Err(error) => {
                        self.monitoring.feeds.data(&feed).history_error = Some(error);
                        self.monitoring.feeds.save(&feed);
                        let message = self.feed_patch(&feed, &[], &[]);
                        self.monitoring.grid_out.push((window, message));
                    }
                }
            }
            Pending::FeedPast { feed, key, .. } => {
                let message = match result {
                    Ok(list) => json!({ "type": "pastAlerts", "key": key, "ok": true, "list": list }),
                    Err(error) => json!({ "type": "pastAlerts", "key": key, "ok": false, "error": error }),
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
        if !added.is_empty() {
            self.record_history(&feed, &added);
        }
    }

    /// The alerts that just arrived, recorded in the feed's history - each alert and day as one entry with that day's
    /// whole count from what is kept here - and asked what came before (the answer becomes each alert's `past`).
    fn record_history(&mut self, feed: &Feed, added: &[String]) {
        if !feed.history.enabled || feed.history.store_id.trim().is_empty() {
            return;
        }
        let day_of = |ms: i64| iso(ms).chars().take(10).collect::<String>();
        let added: std::collections::HashSet<&String> = added.iter().collect();
        let (entries, keys) = {
            let data = self.monitoring.feeds.data_ref(&feed.name);
            let mut wanted: std::collections::HashSet<(String, String)> = Default::default();
            let mut keys: Vec<(String, String)> = Vec::new();
            for a in data.alerts.iter().filter(|a| added.contains(&a.key)) {
                let signature = alerts::signature(a);
                wanted.insert((signature.clone(), day_of(a.at)));
                keys.push((a.key.clone(), signature));
            }
            let days: std::collections::HashSet<&String> = wanted.iter().map(|(_, d)| d).collect();
            let mut entries: BTreeMap<(String, String), Value> = BTreeMap::new();
            for a in data.alerts.iter() {
                let day = day_of(a.at);
                if !days.contains(&day) {
                    continue;
                }
                let signature = alerts::signature(a);
                let id = (signature.clone(), day.clone());
                if !wanted.contains(&id) {
                    continue;
                }
                let entry = entries.entry(id).or_insert_with(|| json!({ "signature": signature, "day": day, "count": 0, "first": a.at, "last": a.at, "title": a.title, "source": a.source, "severity": a.severity, "text": a.text.chars().take(400).collect::<String>() }));
                entry["count"] = json!(entry["count"].as_u64().unwrap_or(0) + 1);
                entry["first"] = json!(entry["first"].as_i64().unwrap_or(a.at).min(a.at));
                entry["last"] = json!(entry["last"].as_i64().unwrap_or(a.at).max(a.at));
            }
            (entries.into_values().collect::<Vec<_>>(), keys)
        };
        if entries.is_empty() {
            return;
        }
        let request = json!({ "kind": "alertHistory", "op": "record", "storeId": feed.history.store_id, "args": { "feed": feed.name, "entries": entries, "threshold": feed.history.threshold, "keepDays": feed.history.keep_days } });
        if let Err(error) = self.exec_request(request, Pending::FeedHistory { feed: feed.name.clone(), keys, started: Instant::now() }) {
            self.monitoring.feeds.data(&feed.name).history_error = Some(error);
        }
    }

    /// The Windows notification for alerts that just arrived, in the mode their worst level has in Settings → Monitoring
    /// (or the feed's own), quiet hours applied. One notification per poll, however many arrived.
    fn announce_feed(&mut self, feed: &Feed, added: &[String]) {
        let now = monitor::now_secs();
        let added: std::collections::HashSet<&String> = added.iter().collect();
        // Only the alerts that arrived are copied out, never the feed's whole list.
        let (snoozed, fresh): (bool, Vec<Alert>) = {
            let data = self.monitoring.feeds.data_ref(&feed.name);
            (
                data.snooze_until.map(|u| u > now).unwrap_or(false),
                data.alerts.iter().filter(|a| added.contains(&a.key) && a.level >= feed.notify_from && alert_state(a, now, feed.open_hours) == "open").cloned().collect(),
            )
        };
        if snoozed {
            return;
        }
        let fresh: Vec<&Alert> = fresh.iter().collect();
        let Some(worst) = fresh.iter().map(|a| a.level).max() else { return };
        let settings = &self.monitoring.settings;
        let mut mode = feed.mode.unwrap_or_else(|| settings.mode_for(worst));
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
        system::notify_styled(&head, &body, Some("Alert feed"), &self.icon_file, &[("Open", "open"), ("Acknowledge", "ack"), ("Snooze 1 hour", "snooze60")], style, move |action| {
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
                let newest = data.alerts.first();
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
                    "newest": newest.map(|a| json!({ "title": a.title, "at": a.at, "severity": a.severity, "source": a.source, "level": a.level })),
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
                json!({ "name": name, "title": f.get("title"), "index": f.get("index"), "by": f.get("by"), "at": f.get("at"), "history": f.get("history").and_then(|h| h.get("enabled")), "here": self.monitoring.feeds.feed(name).is_some() })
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
            "codebases": self.state.projects.iter().map(|p| json!({ "id": p.id, "name": p.name })).collect::<Vec<_>>(),
            "appearance": { "theme": self.state.settings.theme, "accent": self.state.settings.accent },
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
            "historyError": data.history_error,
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
                        // Read from somewhere else now: what was read before no longer says where to read from.
                        let moved = existing.store_id != feed.store_id || existing.index != feed.index || existing.query != feed.query || existing.time_field != feed.time_field;
                        *existing = feed.clone();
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
                let data = self.monitoring.feeds.data(&name);
                let mut changed = 0;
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
                    changed += 1;
                }
                self.monitoring.feeds.save(&name);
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
                if !feed.history.enabled {
                    return Err("This feed keeps no history. Switch it on in the feed's settings (History).".into());
                }
                let key = args.get("key").and_then(Value::as_str).ok_or("Choose an alert.")?.to_string();
                let alert = self.monitoring.feeds.data(&name).alerts.iter().find(|a| a.key == key).cloned().ok_or("That alert is no longer kept.")?;
                let entry = json!({ "signature": alerts::signature(&alert), "source": alert.source, "title": alert.title, "text": alert.text.chars().take(400).collect::<String>() });
                let request = json!({ "kind": "alertHistory", "op": "similar", "storeId": feed.history.store_id, "args": { "feed": name, "alert": entry, "threshold": feed.history.threshold, "keepDays": feed.history.keep_days } });
                self.exec_request(request, Pending::FeedPast { feed: name, key, started: Instant::now() })?;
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
                let history_store = args.get("historyStoreId").and_then(Value::as_str).unwrap_or("").to_string();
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
                    if feed.history.enabled {
                        if history_store.is_empty() {
                            feed.history.enabled = false;
                        } else {
                            feed.history.store_id = history_store.clone();
                        }
                    }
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
                let codebase = args.get("codebase").and_then(Value::as_str).map(String::from);
                let project = codebase.as_deref().and_then(|id| self.state.project(id)).or_else(|| self.state.projects.first()).cloned().ok_or("Add a codebase first: a chat runs in one.")?;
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
                self.monitoring.feeds.file.groups.retain(|g| g.id != id);
                self.monitoring.feeds.store.save_feeds(&self.monitoring.feeds.file)?;
                if shared {
                    let _ = self.store_request("removeGroup", json!({ "id": id }), Pending::GroupWrite { started: Instant::now() });
                }
                Ok(json!({}))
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
                    None if matches!(op, "explain" | "repair" | "past" | "chat" | "createSkill" | "feedOpen" | "feedsShare" | "feedsAddTeam") => Value::Null,
                    None => self.feed_message(&name),
                };
                if !message.is_null() {
                    self.monitoring.grid_out.push((format!("{FEED_PREFIX}{name}"), message));
                }
            }
        }
        result
    }

    /// A shared feed's settings to the team's index - without the connections, which are each person's own.
    fn share_feed(&mut self, feed: &Feed) {
        let mut payload = serde_json::to_value(feed).unwrap_or(Value::Null);
        payload["storeId"] = json!("");
        payload["shared"] = json!(false);
        payload["history"]["storeId"] = json!("");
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
