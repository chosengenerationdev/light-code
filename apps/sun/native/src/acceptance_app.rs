//! The acceptance tests window's side of Fire Code: one window per chat, views worked out off the window's thread,
//! runs in the background with progress, a notification when a run ends while you look elsewhere, and a summary
//! per chat for the tab bar. The engine itself is `acceptance.rs`.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use wry::WebView;

use crate::acceptance::{self as acc, RunItem};
use crate::{send, state, system, App, ScriptState, UserEvent};

pub enum Event {
    View { key: String, message: Value },
    Started { key: String, path: String },
    Finished { key: String, path: String, status: String },
    Done { key: String, outcome: Option<acc::Outcome>, error: Option<String> },
    /// A notification was clicked: bring the window up.
    Open { key: String },
    /// "Ask the agent": text for the chat's message box, the changed files read off the window's thread.
    Prefill { key: String, text: String },
    /// An answer worked out off the window's thread, for that chat's window.
    Reply { key: String, message: Value },
    /// The request for the agent is ready to send: what was uncommitted before it starts, and the message.
    FixReady { key: String, id: String, before: BTreeMap<String, String>, message: String },
    /// The agent finished: what it changed outside the tests, and what it said.
    FixChecked { key: String, id: String, outside: Vec<String>, changed: usize, text: String },
}

/// The chat's agent fixing tests that could not run, then the same features run again.
struct Fix {
    id: String,
    /// Feature path and why it could not run.
    features: Vec<(String, String)>,
    attempt: u32,
    max: u32,
    /// preparing, waiting (for the chat to be free), working, checking.
    state: &'static str,
    before: BTreeMap<String, String>,
    message: String,
    since: Instant,
}

/// How long a fix waits for the chat to finish what it is doing before giving up.
const FIX_WAIT: Duration = Duration::from_secs(30 * 60);

struct Run {
    cancel: Arc<AtomicBool>,
    items: Vec<String>,
    current: Vec<String>,
    done: Vec<(String, String)>,
    started: u64,
    began: Instant,
    /// 0 for a run you started; n for the run after the agent's n-th fix.
    fix_attempt: u32,
}

#[derive(Default)]
pub struct Engine {
    stores: HashMap<String, Arc<Mutex<acc::Store>>>,
    hashes: Arc<Mutex<acc::Hashes>>,
    probes: Arc<Mutex<HashMap<PathBuf, acc::Probe>>>,
    runs: HashMap<String, Run>,
    computing: HashSet<String>,
    again: HashSet<String>,
    /// Windows to open, and messages for open ones - drained by the event loop.
    pub open: Vec<String>,
    pub out: Vec<(String, Value)>,
    /// Chats whose window is open, and the one in front.
    pub windows: HashSet<String>,
    pub focused: Option<String>,
    /// What each chat's last view said, for the tab bar.
    summaries: HashMap<String, Value>,
    /// Fixes under way, by chat.
    fixes: HashMap<String, Fix>,
    next_fix: u64,
}

impl Engine {
    pub fn summaries(&self) -> Value {
        let mut map = serde_json::Map::new();
        for (key, summary) in &self.summaries {
            let mut s = summary.clone();
            if let Some(run) = self.runs.get(key) {
                s["running"] = json!({ "total": run.items.len(), "done": run.done.len() });
            }
            map.insert(key.clone(), s);
        }
        for (key, run) in &self.runs {
            if !map.contains_key(key) {
                map.insert(key.clone(), json!({ "running": { "total": run.items.len(), "done": run.done.len() } }));
            }
        }
        Value::Object(map)
    }

    /// Whether the agent is fixing tests in this chat: its session must open with no page (`eager_session`).
    pub fn fixing(&self, key: &str) -> bool {
        self.fixes.contains_key(key)
    }

    fn fix_json(&self, key: &str) -> Value {
        match self.fixes.get(key) {
            None => Value::Null,
            Some(fix) => json!({
                "features": fix.features.iter().map(|(p, r)| json!({ "path": p, "reason": r })).collect::<Vec<_>>(),
                "attempt": fix.attempt, "max": fix.max, "state": fix.state, "seconds": fix.since.elapsed().as_secs(),
            }),
        }
    }

    fn running(&self, key: &str) -> Value {
        match self.runs.get(key) {
            None => Value::Null,
            Some(run) => json!({
                "items": run.items, "current": run.current,
                "done": run.done.iter().map(|(p, s)| json!({ "path": p, "status": s })).collect::<Vec<_>>(),
                "startedAt": run.started,
            }),
        }
    }
}

/// A feature path the window may name: relative, inside the folder, a `.feature` file that exists.
fn feature_in(folder: &Path, path: &str) -> Option<PathBuf> {
    if path.is_empty() || path.contains("..") || path.contains(':') || path.starts_with(['/', '\\']) || !path.ends_with(".feature") {
        return None;
    }
    let full = folder.join(path);
    full.is_file().then_some(full)
}

impl App {
    fn acceptance_dir(&self, key: &str) -> PathBuf {
        self.state.codebase_dir(&self.paths, key).join("acceptance")
    }

    fn acceptance_store(&mut self, key: &str) -> Arc<Mutex<acc::Store>> {
        let codebase = state::project_of(key).to_string();
        let dir = self.acceptance_dir(key);
        self.acceptance.stores.entry(codebase).or_insert_with(|| Arc::new(Mutex::new(acc::Store::load(&dir)))).clone()
    }

    /// (codebase, chat name, folder, the codebase's own folder, its settings file) - refused for a hub codebase, whose code is not here to run.
    fn acceptance_target(&self, key: &str) -> Result<(String, String, PathBuf, PathBuf, PathBuf), String> {
        let project = self.state.project(key).ok_or("That chat no longer exists.")?;
        if project.hub.is_some() {
            return Err("This codebase lives on a JupyterHub server: its acceptance tests run there, not here.".into());
        }
        let folder = self.state.chat_folder(key).ok_or("That chat no longer exists.")?;
        let name = self.state.chat_title(key).unwrap_or_else(|| project.name.clone());
        Ok((project.id.clone(), name, PathBuf::from(folder), PathBuf::from(&project.path), PathBuf::from(self.state.config_file(key))))
    }

    fn acceptance_env(&self) -> acc::Env {
        let script: &[(String, String)] = match &self.script {
            ScriptState::Done(done) => &done.vars,
            _ => &[],
        };
        let resolved = crate::environment::resolve(&self.state.settings.path_prefix, &self.state.settings.env, &self.vault, script);
        acc::Env { vars: resolved.vars, path: resolved.path }
    }

    pub fn open_acceptance(&mut self, key: &str) {
        self.acceptance.open.push(key.to_string());
    }

    /// The view worked out again, off the window's thread. A request while one is being worked out runs after it.
    pub fn acceptance_refresh(&mut self, key: &str) {
        if self.acceptance.computing.contains(key) {
            self.acceptance.again.insert(key.to_string());
            return;
        }
        let (codebase, name, folder, main_folder, config_file) = match self.acceptance_target(key) {
            Ok(t) => t,
            Err(error) => {
                self.acceptance.out.push((key.to_string(), json!({ "type": "unavailable", "text": error })));
                return;
            }
        };
        self.acceptance.computing.insert(key.to_string());
        let store = self.acceptance_store(key);
        let dir = self.acceptance_dir(key);
        let (hashes, probes, proxy, env, key) = (self.acceptance.hashes.clone(), self.acceptance.probes.clone(), self.proxy.clone(), self.acceptance_env(), key.to_string());
        std::thread::spawn(move || {
            let chat = acc::read_chat(&key, &codebase, &name, &folder, &main_folder);
            let settings = acc::load_settings(&dir);
            let configured = acc::configured_venv(&config_file, &main_folder);
            let python = acc::python_for(&settings, &chat, configured.as_deref());
            let has_features = !acc::feature_files(&folder).is_empty();
            // Asked only when there is something to run: a codebase without features needs no Python.
            let probe = if has_features {
                let known = probes.lock().ok().and_then(|p| p.get(&python).cloned());
                Some(known.unwrap_or_else(|| {
                    let found = acc::probe(&python, &folder, &env);
                    if let Ok(mut p) = probes.lock() {
                        p.insert(python.clone(), found.clone());
                    }
                    found
                }))
            } else {
                None
            };
            let message = acc::compute_view(&acc::ViewInput { chat: &chat, settings: &settings, store: &store, hashes: &hashes, probe: probe.as_ref(), python: &python });
            let _ = proxy.send_event(UserEvent::Acceptance(Box::new(Event::View { key, message })));
        });
    }

    pub fn acceptance_run(&mut self, key: &str, items: Vec<RunItem>) -> Result<(), String> {
        if self.acceptance.fixes.contains_key(key) {
            return Err("The agent is fixing tests in this chat; they run again when it finishes. Stop that first to run others.".into());
        }
        self.acceptance_run_after(key, items, 0)
    }

    fn acceptance_run_after(&mut self, key: &str, items: Vec<RunItem>, fix_attempt: u32) -> Result<(), String> {
        if self.acceptance.runs.contains_key(key) {
            return Err("Tests are already running in this chat - Stop them first, or wait.".into());
        }
        let (codebase, name, folder, main_folder, config_file) = self.acceptance_target(key)?;
        let mut clean: Vec<RunItem> = Vec::new();
        for item in items {
            if feature_in(&folder, &item.path).is_none() {
                return Err(format!("{} is not a feature file in this chat's folder.", item.path));
            }
            if !clean.iter().any(|c| c.path == item.path && c.line == item.line) {
                clean.push(item);
            }
        }
        if clean.is_empty() {
            return Err("Nothing to run.".into());
        }
        let store = self.acceptance_store(key);
        let dir = self.acceptance_dir(key);
        let cancel = Arc::new(AtomicBool::new(false));
        self.acceptance.runs.insert(
            key.to_string(),
            Run { cancel: cancel.clone(), items: clean.iter().map(|i| i.path.clone()).collect(), current: Vec::new(), done: Vec::new(), started: acc::now_ms(), began: Instant::now(), fix_attempt },
        );
        let (hashes, probes, proxy, env, key) = (self.acceptance.hashes.clone(), self.acceptance.probes.clone(), self.proxy.clone(), self.acceptance_env(), key.to_string());
        std::thread::spawn(move || {
            acc::save_plan(&dir, &key, &clean, acc::now_ms());
            let chat = acc::read_chat(&key, &codebase, &name, &folder, &main_folder);
            let settings = acc::load_settings(&dir);
            let configured = acc::configured_venv(&config_file, &main_folder);
            let python = acc::python_for(&settings, &chat, configured.as_deref());
            // Asked again before every run: a package installed since is seen.
            let probe = acc::probe(&python, &folder, &env);
            if let Ok(mut p) = probes.lock() {
                p.insert(python.clone(), probe.clone());
            }
            if !probe.behave {
                let error = probe.error.unwrap_or_else(|| "behave could not be run.".into());
                let _ = proxy.send_event(UserEvent::Acceptance(Box::new(Event::Done { key, outcome: None, error: Some(error) })));
                return;
            }
            struct Report {
                key: String,
                proxy: tao::event_loop::EventLoopProxy<UserEvent>,
            }
            impl acc::Progress for Report {
                fn started(&self, path: &str) {
                    let _ = self.proxy.send_event(UserEvent::Acceptance(Box::new(Event::Started { key: self.key.clone(), path: path.into() })));
                }
                fn finished(&self, path: &str, status: &str) {
                    let _ = self.proxy.send_event(UserEvent::Acceptance(Box::new(Event::Finished { key: self.key.clone(), path: path.into(), status: status.into() })));
                }
            }
            let coverage = settings.coverage && probe.coverage;
            // Python 3.12 and later: coverage's low-overhead monitoring, ignored by a coverage older than 7.4.
            let version: Vec<u32> = probe.version.split('.').filter_map(|p| p.parse().ok()).collect();
            let fast_coverage = coverage && version.len() >= 2 && (version[0], version[1]) >= (3, 12);
            let request = acc::RunRequest { fast_coverage, chat, items: clean, settings, python, env, coverage };
            let outcome = acc::run(request, store, hashes, cancel, Arc::new(Report { key: key.clone(), proxy: proxy.clone() }));
            let _ = proxy.send_event(UserEvent::Acceptance(Box::new(Event::Done { key, outcome: Some(outcome), error: None })));
        });
        Ok(())
    }

    pub fn acceptance_event(&mut self, event: Event, webview: &WebView) {
        match event {
            Event::View { key, message } => {
                self.acceptance.computing.remove(&key);
                let totals = message["totals"].clone();
                let features = message["features"].as_array().map(|f| f.len()).unwrap_or(0);
                self.acceptance.summaries.insert(key.clone(), json!({ "totals": totals, "features": features }));
                let mut message = message;
                message["running"] = self.acceptance.running(&key);
                message["fixing"] = self.acceptance.fix_json(&key);
                self.acceptance.out.push((key.clone(), message));
                if self.acceptance.again.remove(&key) {
                    self.acceptance_refresh(&key);
                }
                send(webview, json!({ "type": "acceptance", "summaries": self.acceptance.summaries() }));
            }
            Event::Started { key, path } => {
                if let Some(run) = self.acceptance.runs.get_mut(&key) {
                    run.current.push(path);
                }
                self.acceptance_progress(&key, webview);
            }
            Event::Finished { key, path, status } => {
                if let Some(run) = self.acceptance.runs.get_mut(&key) {
                    run.current.retain(|p| *p != path);
                    run.done.push((path, status));
                }
                self.acceptance_progress(&key, webview);
                self.acceptance_refresh(&key);
            }
            Event::Done { key, outcome, error } => {
                let run = self.acceptance.runs.remove(&key);
                if let Some(error) = error {
                    self.acceptance.out.push((key.clone(), json!({ "type": "notice", "level": "error", "text": error })));
                }
                self.acceptance.out.push((key.clone(), json!({ "type": "running", "running": Value::Null })));
                let dir = self.acceptance_dir(&key);
                if let (Some(outcome), Some(run)) = (outcome, run) {
                    // Ended here, stopped or not: nothing is left over to finish later.
                    acc::clear_plan(&dir, &key);
                    self.acceptance_announce(&key, &outcome, run.began.elapsed().as_secs());
                    if !outcome.stopped && !outcome.technical.is_empty() {
                        let settings = acc::load_settings(&dir);
                        if settings.ask_agent_to_fix && run.fix_attempt < settings.fix_attempts {
                            self.acceptance_begin_fix(&key, outcome.technical, run.fix_attempt + 1, settings.fix_attempts);
                        } else if run.fix_attempt > 0 {
                            let names = outcome.technical.iter().map(|(p, _)| p.as_str()).collect::<Vec<_>>().join(", ");
                            self.acceptance.out.push((key.clone(), json!({ "type": "notice", "level": "error", "text": format!("Still could not run after {} fix(es) by the agent: {names}. Look at them in the chat, or fix them by hand.", run.fix_attempt) })));
                        }
                    }
                }
                self.acceptance_refresh(&key);
                send(webview, json!({ "type": "acceptance", "summaries": self.acceptance.summaries() }));
            }
            Event::FixReady { key, id, before, message } => {
                let Some(fix) = self.acceptance.fixes.get_mut(&key) else { return };
                if fix.id != id {
                    return;
                }
                fix.before = before;
                fix.message = message;
                fix.state = "waiting";
                fix.since = Instant::now();
                self.acceptance_send_fix(&key, webview);
                self.acceptance_fix_progress(&key);
            }
            Event::FixChecked { key, id, outside, changed, text } => {
                let Some(fix) = self.acceptance.fixes.remove(&key) else { return };
                if fix.id != id {
                    self.acceptance.fixes.insert(key, fix);
                    return;
                }
                self.acceptance.out.push((key.clone(), json!({ "type": "fixResult", "ok": true, "text": text, "outside": outside, "changed": changed, "attempt": fix.attempt })));
                self.acceptance_fix_progress(&key);
                let items: Vec<RunItem> = fix.features.iter().map(|(p, _)| RunItem { path: p.clone(), line: None }).collect();
                if let Err(text) = self.acceptance_run_after(&key, items, fix.attempt) {
                    self.acceptance.out.push((key.clone(), json!({ "type": "notice", "level": "error", "text": text })));
                } else {
                    let running = self.acceptance.running(&key);
                    self.acceptance.out.push((key.clone(), json!({ "type": "running", "running": running })));
                }
            }
            Event::Open { key } => self.open_acceptance(&key),
            Event::Reply { key, message } => self.acceptance.out.push((key, message)),
            Event::Prefill { key, text } => {
                self.monitoring.shell_out.push(json!({
                    "type": "prefillChat", "id": key, "text": text, "select": true,
                    "notice": "The chat has the question about which features the changes affect - press Enter to send it.",
                }));
            }
        }
    }

    fn acceptance_progress(&mut self, key: &str, webview: &WebView) {
        let running = self.acceptance.running(key);
        self.acceptance.out.push((key.to_string(), json!({ "type": "running", "running": running })));
        send(webview, json!({ "type": "acceptance", "summaries": self.acceptance.summaries() }));
    }

    /// A Windows notification when a run of some length ends while its window is not the one in front.
    fn acceptance_announce(&self, key: &str, outcome: &acc::Outcome, seconds: u64) {
        if outcome.stopped || (self.acceptance.focused.as_deref() == Some(key)) || seconds < 15 {
            return;
        }
        let chat = self.state.chat_title(key).unwrap_or_else(|| "A chat".into());
        let total = outcome.passed + outcome.failed + outcome.other;
        let body = if outcome.failed == 0 {
            format!("All {total} feature(s) passed.")
        } else {
            format!("{} of {total} feature(s) failed: {}", outcome.failed, outcome.failed_names.iter().take(3).map(|p| p.rsplit('/').next().unwrap_or(p)).collect::<Vec<_>>().join(", "))
        };
        let (proxy, key) = (self.proxy.clone(), key.to_string());
        system::notify(&format!("Acceptance tests · {chat}"), &body, None, &self.icon_file, &[("Show results", "open")], move |_| {
            let _ = proxy.send_event(UserEvent::Acceptance(Box::new(Event::Open { key: key.clone() })));
        });
    }

    /// Open windows look again every 15 seconds while nothing runs there: an edit by the agent shows as "needs a run".
    pub fn acceptance_tick(&mut self, webview: &WebView) {
        // A fix waiting for its chat to be free is sent once it is (every 3 seconds).
        let waiting: Vec<String> = self.acceptance.fixes.iter().filter(|(_, f)| f.state == "waiting").map(|(k, _)| k.clone()).collect();
        for key in waiting {
            self.acceptance_send_fix(&key, webview);
        }
        if self.ticks % 5 != 2 {
            return;
        }
        let keys: Vec<String> = self.acceptance.windows.iter().filter(|k| !self.acceptance.runs.contains_key(*k)).cloned().collect();
        for key in keys {
            self.acceptance_refresh(&key);
        }
    }

    /// The chat's agent is asked to fix the tests that could not run; when it finishes they run again.
    fn acceptance_begin_fix(&mut self, key: &str, features: Vec<(String, String)>, attempt: u32, max: u32) {
        let Ok((codebase, name, folder, main_folder, config_file)) = self.acceptance_target(key) else { return };
        self.acceptance.next_fix += 1;
        let id = format!("acc-{}", self.acceptance.next_fix);
        self.acceptance.fixes.insert(
            key.to_string(),
            Fix { id: id.clone(), features: features.clone(), attempt, max, state: "preparing", before: BTreeMap::new(), message: String::new(), since: Instant::now() },
        );
        self.acceptance_fix_progress(key);
        let store = self.acceptance_store(key);
        let dir = self.acceptance_dir(key);
        let (proxy, key) = (self.proxy.clone(), key.to_string());
        std::thread::spawn(move || {
            let before = acc::dirty_files(&folder);
            let chat = acc::read_chat(&key, &codebase, &name, &folder, &main_folder);
            let configured = acc::configured_venv(&config_file, &main_folder);
            let python = acc::python_for(&acc::load_settings(&dir), &chat, configured.as_deref());
            let detailed: Vec<(String, String, String)> = features
                .iter()
                .map(|(path, reason)| {
                    let log = store.lock().ok().and_then(|s| s.records(path).first().and_then(|r| r.log.clone()));
                    let tail = log.map(|name| acc::log_tail(&dir, &name, 25)).unwrap_or_default();
                    (path.clone(), reason.clone(), tail)
                })
                .collect();
            let message = acc::fix_request(&detailed, attempt, max, &python);
            let _ = proxy.send_event(UserEvent::Acceptance(Box::new(Event::FixReady { key, id, before, message })));
        });
    }

    /// Sends the fix to the chat once its agent is free; starts the chat's agent when it is asleep.
    fn acceptance_send_fix(&mut self, key: &str, webview: &WebView) {
        let Some(fix) = self.acceptance.fixes.get(key) else { return };
        if fix.state != "waiting" {
            return;
        }
        if fix.since.elapsed() > FIX_WAIT {
            self.acceptance.fixes.remove(key);
            self.acceptance.out.push((key.to_string(), json!({ "type": "fixResult", "ok": false, "text": "The chat stayed busy for 30 minutes, so the agent was not asked to fix the tests. Run them again when it is free." })));
            self.acceptance_fix_progress(key);
            return;
        }
        let up = self.runtime.get(key).is_some_and(|rt| rt.process.is_some());
        if !up {
            self.start(key, webview);
            return;
        }
        let Some(rt) = self.runtime.get(key) else { return };
        if rt.url.is_none() || rt.agent != "idle" {
            return;
        }
        let task = json!({ "type": "agentTask", "id": fix.id, "from": "Acceptance tests", "origin": "acceptance", "message": fix.message, "depth": 1 });
        let sent = rt.process.as_ref().is_some_and(|p| p.send_line(&task));
        if sent {
            if let Some(fix) = self.acceptance.fixes.get_mut(key) {
                fix.state = "working";
                fix.since = Instant::now();
            }
            self.acceptance_fix_progress(key);
            let chat = self.state.chat_title(key).unwrap_or_else(|| "the chat".into());
            send(webview, json!({ "type": "notice", "level": "info", "text": format!("Acceptance tests: the agent in \"{chat}\" is fixing tests that could not run.") }));
        }
    }

    /// The agent's answer to a fix (an `agentDone` whose id is one of ours). True when it was one.
    pub fn acceptance_fix_done(&mut self, from: &str, payload: &Value) -> bool {
        let Some(id) = payload.get("id").and_then(Value::as_str) else { return false };
        if !id.starts_with("acc-") {
            return false;
        }
        let Some(fix) = self.acceptance.fixes.get_mut(from) else { return true };
        if fix.id != id || fix.state != "working" {
            return true;
        }
        let ok = payload.get("ok") == Some(&Value::Bool(true));
        let waiting = payload.get("waiting") == Some(&Value::Bool(true));
        let text = payload.get("text").and_then(Value::as_str).unwrap_or("").chars().take(4000).collect::<String>();
        // Refused because the chat had started a reply after all: waited for again.
        if !ok && text.contains("was busy with another turn") {
            fix.state = "waiting";
            fix.since = Instant::now();
            self.acceptance_fix_progress(from);
            return true;
        }
        if !ok || waiting {
            let attempt = fix.attempt;
            self.acceptance.fixes.remove(from);
            let said = if waiting { format!("The agent is waiting for you in the chat:\n{text}") } else { text };
            self.acceptance.out.push((from.to_string(), json!({ "type": "fixResult", "ok": false, "text": said, "attempt": attempt })));
            self.acceptance_fix_progress(from);
            return true;
        }
        fix.state = "checking";
        let (id, before, features) = (fix.id.clone(), fix.before.clone(), fix.features.iter().map(|(p, _)| p.clone()).collect::<Vec<_>>());
        self.acceptance_fix_progress(from);
        let Some(folder) = self.state.chat_folder(from).map(PathBuf::from) else { return true };
        let (proxy, key) = (self.proxy.clone(), from.to_string());
        std::thread::spawn(move || {
            let changed = acc::changed_between(&before, &acc::dirty_files(&folder));
            let outside: Vec<String> = changed.iter().filter(|p| !acc::is_test_file(&folder, p, &features)).cloned().collect();
            let _ = proxy.send_event(UserEvent::Acceptance(Box::new(Event::FixChecked { key, id, outside, changed: changed.len(), text })));
        });
        true
    }

    /// The chat's host stopped while its agent was fixing tests: no answer will come.
    pub fn acceptance_host_exited(&mut self, key: &str) {
        if self.acceptance.fixes.get(key).is_some_and(|f| f.state == "working") {
            self.acceptance.fixes.remove(key);
            self.acceptance.out.push((key.to_string(), json!({ "type": "fixResult", "ok": false, "text": "The chat's agent stopped before it finished fixing the tests." })));
            self.acceptance_fix_progress(key);
        }
    }

    fn acceptance_fix_progress(&mut self, key: &str) {
        let fixing = self.acceptance.fix_json(key);
        self.acceptance.out.push((key.to_string(), json!({ "type": "fixing", "fixing": fixing })));
    }

    pub fn acceptance_closed(&mut self, key: &str) {
        self.acceptance.windows.remove(key);
        if self.acceptance.focused.as_deref() == Some(key) {
            self.acceptance.focused = None;
        }
    }

    /// A message from an acceptance window. The answer, if any, goes back to that window.
    pub fn acceptance_command(&mut self, key: &str, body: &str) -> Option<Value> {
        let request: Value = serde_json::from_str(body).ok()?;
        let cmd = request["cmd"].as_str().unwrap_or("");
        match cmd {
            "ready" => {
                self.acceptance.windows.insert(key.to_string());
                self.acceptance_refresh(key);
                Some(json!({ "type": "appearance", "theme": self.state.settings.theme, "accent": self.state.settings.accent }))
            }
            "refresh" => {
                self.acceptance_refresh(key);
                None
            }
            "run" => {
                let items: Vec<RunItem> = serde_json::from_value(request["items"].clone()).unwrap_or_default();
                Some(match self.acceptance_run(key, items) {
                    Ok(()) => json!({ "type": "running", "running": self.acceptance.running(key) }),
                    Err(text) => json!({ "type": "notice", "level": "error", "text": text }),
                })
            }
            "stop" => {
                if let Some(run) = self.acceptance.runs.get(key) {
                    run.cancel.store(true, Ordering::Relaxed);
                }
                if let Some(fix) = self.acceptance.fixes.remove(key) {
                    self.acceptance_fix_progress(key);
                    if fix.state == "working" {
                        return Some(json!({ "type": "notice", "level": "info", "text": "Fire Code stopped waiting for the fix. The agent may still be working in the chat - stop it there if you want." }));
                    }
                }
                Some(json!({ "type": "notice", "level": "info", "text": "Stopping…" }))
            }
            // "Ask the agent to fix": features that could not run, given to the chat's agent by hand.
            "fix" => {
                if self.acceptance.runs.contains_key(key) || self.acceptance.fixes.contains_key(key) {
                    return Some(json!({ "type": "notice", "level": "error", "text": "Wait for the run, or the fix, to finish first." }));
                }
                let folder = self.state.chat_folder(key).map(PathBuf::from)?;
                let features: Vec<(String, String)> = request["features"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .take(200)
                    .filter_map(|f| {
                        let path = f["path"].as_str()?.to_string();
                        feature_in(&folder, &path)?;
                        Some((path, f["reason"].as_str().unwrap_or("it could not run").chars().take(300).collect()))
                    })
                    .collect();
                if features.is_empty() {
                    return Some(json!({ "type": "notice", "level": "error", "text": "No feature that could not run was named." }));
                }
                let max = acc::load_settings(&self.acceptance_dir(key)).fix_attempts.max(1);
                self.acceptance_begin_fix(key, features, 1, max);
                None
            }
            "source" => {
                let path = request["path"].as_str().unwrap_or("");
                let folder = self.state.chat_folder(key).map(PathBuf::from)?;
                Some(match feature_in(&folder, path).and_then(|f| std::fs::read_to_string(f).ok()) {
                    Some(text) => json!({ "type": "source", "path": path, "text": text }),
                    None => json!({ "type": "notice", "level": "error", "text": format!("{path} could not be read.") }),
                })
            }
            "log" => {
                let name = request["name"].as_str().unwrap_or("");
                let dir = self.acceptance_dir(key);
                Some(match acc::read_log(&dir, name) {
                    Some(text) => json!({ "type": "log", "name": name, "text": text }),
                    None => json!({ "type": "notice", "level": "error", "text": "That run's output is no longer kept." }),
                })
            }
            "saveSettings" => {
                let parsed: Result<acc::Settings, String> = serde_json::from_value(request["settings"].clone()).map_err(|e| format!("The settings could not be read: {e}"));
                Some(match parsed.and_then(acc::Settings::clean).and_then(|s| acc::save_settings(&self.acceptance_dir(key), &s)) {
                    Ok(()) => {
                        if let Ok(mut p) = self.acceptance.probes.lock() {
                            p.clear();
                        }
                        self.acceptance_refresh(key);
                        json!({ "type": "saved" })
                    }
                    Err(text) => json!({ "type": "notice", "level": "error", "text": text }),
                })
            }
            // Clearing results (asked for), one feature or all of them. Results are the codebase's, shared by its chats.
            "forget" | "forgetAll" => {
                if self.acceptance.runs.contains_key(key) {
                    return Some(json!({ "type": "notice", "level": "error", "text": "Stop the run first, then clear the results." }));
                }
                let path = request["path"].as_str().unwrap_or("").to_string();
                let store = self.acceptance_store(key);
                if let Ok(mut s) = store.lock() {
                    if cmd == "forgetAll" {
                        s.forget_all();
                    } else {
                        s.forget(&path);
                    }
                    s.save();
                }
                self.acceptance_refresh(key);
                Some(json!({ "type": "notice", "level": "info", "text": if cmd == "forgetAll" { "Every result was cleared.".to_string() } else { format!("Cleared the results of {path}.") } }))
            }
            // A feature put in a group by hand, or taken out of it (an empty group).
            "setGroup" => {
                let path = request["path"].as_str().unwrap_or("").trim().to_string();
                let group = request["group"].as_str().unwrap_or("").to_string();
                if path.is_empty() || path.contains("..") {
                    return None;
                }
                let dir = self.acceptance_dir(key);
                let mut settings = acc::load_settings(&dir);
                if group.trim().is_empty() {
                    settings.groups.remove(&path);
                } else {
                    settings.groups.insert(path, group);
                }
                Some(match settings.clean().and_then(|s| acc::save_settings(&dir, &s)) {
                    Ok(()) => {
                        self.acceptance_refresh(key);
                        return None;
                    }
                    Err(text) => json!({ "type": "notice", "level": "error", "text": text }),
                })
            }
            "openFile" => {
                let path = request["path"].as_str().unwrap_or("");
                let line = request["line"].as_u64().unwrap_or(1);
                let folder = self.state.chat_folder(key).map(PathBuf::from)?;
                let full = folder.join(path);
                let safe = !path.contains("..") && full.is_file() && !full.to_string_lossy().contains(['&', '|', '<', '>', '^', '%', '"']);
                Some(if safe && system::open_in_vscode_at(&full.to_string_lossy(), line) {
                    json!({ "type": "notice", "level": "info", "text": format!("Opened {path} in VS Code.") })
                } else {
                    json!({ "type": "notice", "level": "error", "text": "VS Code's `code` command was not found on PATH, or the file name cannot be passed to it." })
                })
            }
            "askAgent" => {
                let (_, _, folder, main_folder, _) = match self.acceptance_target(key) {
                    Ok(t) => t,
                    Err(text) => return Some(json!({ "type": "notice", "level": "error", "text": text })),
                };
                let features: Vec<(String, String, String)> = request["features"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .take(400)
                    .map(|f| (f["path"].as_str().unwrap_or("").chars().take(300).collect(), f["name"].as_str().unwrap_or("").chars().take(200).collect(), f["status"].as_str().unwrap_or("").chars().take(20).collect()))
                    .filter(|(p, _, _): &(String, String, String)| !p.is_empty())
                    .collect();
                let (proxy, key) = (self.proxy.clone(), key.to_string());
                std::thread::spawn(move || {
                    let text = acc::impact_question(&folder, &main_folder, &features);
                    let _ = proxy.send_event(UserEvent::Acceptance(Box::new(Event::Prefill { key, text })));
                });
                Some(json!({ "type": "notice", "level": "info", "text": "Asking in the chat…" }))
            }
            "pythons" => {
                // Every Python found for this chat, each asked whether behave and coverage are there.
                let (codebase, name, folder, main_folder, config_file) = match self.acceptance_target(key) {
                    Ok(t) => t,
                    Err(text) => return Some(json!({ "type": "notice", "level": "error", "text": text })),
                };
                let (proxy, env, key) = (self.proxy.clone(), self.acceptance_env(), key.to_string());
                std::thread::spawn(move || {
                    let chat = acc::read_chat(&key, &codebase, &name, &folder, &main_folder);
                    let configured = acc::configured_venv(&config_file, &main_folder);
                    let found: Vec<Value> = std::thread::scope(|scope| {
                        let asks: Vec<_> = acc::python_candidates(&chat, configured.as_deref())
                            .into_iter()
                            .map(|(path, source)| {
                                let (folder, env) = (&folder, &env);
                                scope.spawn(move || {
                                    let probe = acc::probe(&path, folder, env);
                                    json!({ "path": path.to_string_lossy(), "source": source, "probe": probe })
                                })
                            })
                            .collect();
                        asks.into_iter().filter_map(|a| a.join().ok()).collect()
                    });
                    let _ = proxy.send_event(UserEvent::Acceptance(Box::new(Event::Reply { key, message: json!({ "type": "pythons", "pythons": found }) })));
                });
                None
            }
            "focus" => {
                self.acceptance.focused = request["focused"].as_bool().unwrap_or(false).then(|| key.to_string());
                None
            }
            _ => None,
        }
    }
}
