//! One settings file for every codebase (asked for: "provide an option in Fire Code to choose one of existing configs as
//! global config ... do this check only once when Fire Code starts and future chats or sessions can be started very
//! quick").
//!
//! Each chat is its own host, and each host found out for itself what a chat needs before it can answer: where uv is,
//! whether the Python environment exists and which packages it lacks, and what every MCP server offers. Those answers
//! were kept per codebase (`projects/<id>/codebase`), because codebases had their own settings. With one settings file
//! for all of them the answers are the same everywhere, so they are kept once, in `shared-cache`
//! (`--shared-cache-dir`), and worked out once when Fire Code starts: the **preparing host** opens a session with no
//! page, does exactly what a chat's start does, writes `prepared.json` and exits. Every chat started afterwards reads
//! the remembered answers (uv and packages: `python/envCache.ts`; tools: `mcp/toolCache.ts`), so it offers its tools at
//! once and starts its servers in the background instead of waiting for them.
//!
//! The preparer is started again when the setting changes and when "Prepare again" is pressed; never while one runs.

use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::time::Instant;
use wry::WebView;

use crate::host::{self, HostProcess, LaunchSpec};
use crate::{environment, send, system, App, ScriptState, UserEvent, SHELL_ORIGIN};

/// The preparing host's id in the host events - never a chat's.
pub const PREPARE_ID: &str = "~prepare";
/// Longer than the slowest MCP server is given (60 s) plus Python's setup.
const PREPARE_LIMIT_SECS: u64 = 240;
/// How long a chat started on the shared settings file waits for the preparer before it starts anyway (asked for:
/// "starting and checking everything once and reusing in all the chats"). Chats that started alongside the preparer each
/// did the same uv, Python and MCP work in the same shared folders at the same moment - slow for all of them, and the
/// reported "preparing forever". Waiting means the work is done once and every chat starts from its answers; past this a
/// chat starts and finishes for itself what is still missing.
const HOLD_CHATS_SECS: u64 = 90;

#[derive(Default)]
pub struct Preparer {
    process: Option<HostProcess>,
    generation: u64,
    started: Option<Instant>,
    /// Asked for while the startup script runs: started when it has finished.
    after_script: bool,
    /// The last failure, in words, until the next run.
    error: Option<String>,
    /// Chats asked to start while it runs: started when it finishes, or after `HOLD_CHATS_SECS`.
    waiting: Vec<String>,
    /// Chats that were working when the settings file changed: started again on it once idle and off screen.
    switch_later: Vec<String>,
}

impl Preparer {
    pub fn running(&self) -> bool {
        self.process.is_some()
    }

    /// Whether a chat on the shared settings file should wait for it now.
    pub fn holds_chats(&self) -> bool {
        self.process.is_some() && self.started.map(|s| s.elapsed().as_secs() < HOLD_CHATS_SECS).unwrap_or(false)
    }

    /// A chat to start once preparing is over.
    pub fn hold(&mut self, id: &str) {
        if !self.waiting.iter().any(|w| w == id) {
            self.waiting.push(id.to_string());
        }
    }

    pub fn holding(&self, id: &str) -> bool {
        self.waiting.iter().any(|w| w == id)
    }
}

impl App {
    fn prepared_file(&self) -> PathBuf {
        self.paths.shared_cache().join("prepared.json")
    }

    /// What the settings page shows under the switch.
    pub fn prepare_status(&self) -> Value {
        let global = self.state.global_config();
        let report: Option<Value> = std::fs::read_to_string(self.prepared_file()).ok().and_then(|t| serde_json::from_str(&t).ok());
        json!({
            "type": "prepareStatus",
            "globalConfig": self.state.settings.global_config,
            "inUse": global,
            "missing": self.state.settings.global_config.is_some() && global.is_none(),
            "running": self.prepare.running(),
            "error": self.prepare.error,
            "report": if global.is_some() { report.unwrap_or(Value::Null) } else { Value::Null },
        })
    }

    /// Starts the preparing host, when one settings file is chosen and none runs. Waits for the startup script.
    pub fn prepare_now(&mut self, webview: &WebView) {
        let Some(config) = self.state.global_config() else { return };
        if self.prepare.running() {
            return;
        }
        if matches!(self.script, ScriptState::Running) {
            self.prepare.after_script = true;
            return;
        }
        self.prepare.after_script = false;
        let shared = self.paths.shared_cache();
        let workspace = shared.join("workspace");
        let _ = std::fs::create_dir_all(&workspace);
        let script: &[(String, String)] = match &self.script {
            ScriptState::Done(done) => &done.vars,
            _ => &[],
        };
        let environment = environment::resolve(&self.state.settings.path_prefix, &self.state.settings.env, &self.vault, script);
        self.prepare.generation += 1;
        let generation = self.prepare.generation;
        let proxy = self.proxy.clone();
        let spec = LaunchSpec {
            id: PREPARE_ID.to_string(),
            generation,
            node: system::node_executable(),
            host_script: system::host_script(),
            workspace: workspace.to_string_lossy().to_string(),
            data_dir: shared.join("host"),
            config_file: config,
            secrets_file: self.paths.vault_paths().secrets_file(),
            log_file: shared.join("prepare.log"),
            frame_ancestor: SHELL_ORIGIN.to_string(),
            ripgrep: system::bundled_ripgrep(),
            vault_key: self.vault.key_hex(),
            credentials_file: self.vault.credentials_file().clone(),
            reach_anywhere: false,
            fast_fs: system::fast_fs(),
            qdrant: system::bundled_qdrant(),
            env: environment.vars,
            path: environment.path,
            no_schedules: true,
            resume_interrupted: false,
            siblings: Vec::new(),
            sibling_hubs: Vec::new(),
            change_ledger: shared.join("changes.jsonl"),
            jupyter_hub: None,
            approved_tools: system::shared_approvals_file(),
            mirror_dir: self.paths.mirrors(),
            codebase_dir: shared.join("codebase"),
            mention_name: "prepare".into(),
            chat_label: "Preparing".into(),
            monitoring: false,
            monitor_executor: false,
            eager_session: false,
            extra_tool_folders: Vec::new(),
            opencode_token: None,
            shared_cache_dir: Some(shared.clone()),
            prepare: Some(self.prepared_file()),
            // Every codebase on the shared file whose files are on this computer (a hub codebase's code is on the hub).
            prepare_codebases: {
                let mut folders: Vec<String> = Vec::new();
                for project in self.state.projects.iter().filter(|p| p.hub.is_none()) {
                    // A branch chat works in a folder of its own, on the same settings file.
                    for folder in std::iter::once(&project.path).chain(project.chats.iter().filter_map(|chat| chat.folder.as_ref())) {
                        if Path::new(folder).is_dir() && !folders.iter().any(|f| f.eq_ignore_ascii_case(folder)) {
                            folders.push(folder.clone());
                        }
                    }
                }
                folders
            },
        };
        // An old report is not this run's: removed first, so a run that dies says so instead of showing the last one.
        let _ = std::fs::remove_file(self.prepared_file());
        match host::launch(spec, move |event| {
            let _ = proxy.send_event(UserEvent::Host(event));
        }) {
            Ok(process) => {
                self.prepare.process = Some(process);
                self.prepare.started = Some(Instant::now());
                self.prepare.error = None;
            }
            Err(error) => {
                self.prepare.error = Some(error);
                self.release_held_chats(webview);
            }
        }
        send(webview, self.prepare_status());
    }

    /// The chats that waited for the preparer start now - from its answers when it finished.
    fn release_held_chats(&mut self, webview: &WebView) {
        for id in std::mem::take(&mut self.prepare.waiting) {
            if self.runtime.get(&id).map(|r| r.process.is_none() && r.phase == crate::Phase::Starting).unwrap_or(false) {
                self.start(&id, webview);
            }
        }
    }

    /// The startup script finished: a preparer that waited for it starts now.
    pub fn prepare_after_script(&mut self, webview: &WebView) {
        if self.prepare.after_script {
            self.prepare_now(webview);
        }
    }

    /// The preparing host exited: its report is on disk, or it failed.
    pub fn prepare_exited(&mut self, generation: u64, code: Option<i32>, tail: &str, webview: &WebView) {
        if generation != self.prepare.generation {
            return;
        }
        self.prepare.process = None;
        self.prepare.started = None;
        if !self.prepared_file().is_file() {
            let last: Vec<&str> = tail.lines().rev().take(3).collect::<Vec<_>>().into_iter().rev().collect();
            self.prepare.error = Some(format!(
                "Preparing stopped before it finished (exit code {}). {} Its log is shared-cache\\prepare.log in Fire Code's data folder.",
                code.map(|c| c.to_string()).unwrap_or_else(|| "none".into()),
                last.join(" ")
            ));
        }
        send(webview, self.prepare_status());
        self.release_held_chats(webview);
    }

    /// From the 3-second tick: a preparer that is taking far too long is stopped (chats then find out for themselves).
    pub fn prepare_tick(&mut self, webview: &WebView) {
        self.switch_finished_chats(webview);
        if !self.prepare.waiting.is_empty() && !self.prepare.holds_chats() {
            self.release_held_chats(webview);
        }
        if self.prepare.started.map(|s| s.elapsed().as_secs() > PREPARE_LIMIT_SECS).unwrap_or(false) {
            self.prepare.generation += 1;
            if let Some(process) = self.prepare.process.take() {
                process.stop();
            }
            self.prepare.started = None;
            self.release_held_chats(webview);
            self.prepare.error = Some(format!("Preparing took more than {} minutes and was stopped. Chats find out for themselves when they start.", PREPARE_LIMIT_SECS / 60));
            send(webview, self.prepare_status());
        }
    }

    /// A chat that was working when the settings file changed starts again on it once it is idle and not on screen
    /// (never mid-turn, never under the person's eyes); not while the preparer runs, so it starts from its answers.
    fn switch_finished_chats(&mut self, webview: &WebView) {
        if self.prepare.switch_later.is_empty() || self.prepare.running() {
            return;
        }
        let mut keep = Vec::new();
        for id in std::mem::take(&mut self.prepare.switch_later) {
            let Some(rt) = self.runtime.get(&id) else { continue };
            if rt.process.is_none() {
                continue; // stopped meanwhile: its next start reads the new file anyway
            }
            if rt.agent == "idle" && self.active.as_deref() != Some(id.as_str()) {
                self.stop(&id, crate::Phase::Stopped);
                self.start(&id, webview);
            } else {
                keep.push(id);
            }
        }
        self.prepare.switch_later = keep;
    }

    /// Every chat whose agent is idle stops (a host reads its settings file once, and one still starting is stopped in the
    /// middle of finding things out for itself); the ids stopped, and the names of those working or waiting for the
    /// user, which are left alone.
    fn stop_idle_chats(&mut self) -> (Vec<String>, Vec<String>, Vec<String>) {
        let mut idle = Vec::new();
        let mut busy = Vec::new();
        let mut working = Vec::new();
        for (id, rt) in &self.runtime {
            if rt.process.is_none() || id.starts_with('~') || self.spare.is(id) {
                continue;
            }
            if rt.agent == "idle" {
                idle.push(id.clone());
            } else {
                busy.push(self.state.chat_title(id).unwrap_or_else(|| id.clone()));
                working.push(id.clone());
            }
        }
        for id in &idle {
            self.stop(id, crate::Phase::Stopped);
        }
        (idle, busy, working)
    }

    /// Settings → "One settings file for every codebase": chosen, changed or switched off. Idle chats start again on it;
    /// a chat that is working keeps its settings until it is restarted.
    pub fn set_global_config(&mut self, file: Option<String>, webview: &WebView) {
        let file = file.map(|f| f.trim().to_string()).filter(|f| !f.is_empty());
        if let Some(f) = &file {
            if !std::path::Path::new(f).is_file() {
                send(webview, json!({ "type": "notice", "level": "error", "text": format!("{f} does not exist. Choose a settings file a codebase already uses.") }));
                send(webview, self.prepare_status());
                return;
            }
        }
        if file == self.state.settings.global_config {
            send(webview, self.prepare_status());
            return;
        }
        self.state.settings.global_config = file;
        self.state.save(&self.paths);
        // The running preparer was for the old file.
        self.prepare.generation += 1;
        if let Some(process) = self.prepare.process.take() {
            process.stop();
        }
        self.prepare.started = None;
        self.prepare.error = None;
        // Asked for: "immediately stop the preparations by all the chats and focus only on the enablement". Restarting
        // chats before the preparer ran meant they all found out the same things at the same moment, in the same shared
        // folders, as the preparer. So: every idle chat (one still starting included) and the chat kept ready stop first,
        // the preparer starts, and only then are the chats started again - `start` holds them until it has finished
        // (or HOLD_CHATS_SECS), so each starts from its answers.
        self.drop_spare(false, webview);
        let (stopped, busy, working) = self.stop_idle_chats();
        self.prepare.switch_later = working;
        self.prepare_now(webview);
        for id in &stopped {
            self.start(id, webview);
        }
        let restarted = stopped.len();
        self.push_projects(webview);
        send(webview, self.prepare_status());
        let when = if self.prepare.running() { " once Fire Code has prepared" } else { "" };
        let mut text = match restarted {
            0 => "Saved. Chats started from now use it.".to_string(),
            n => format!("Saved. {n} idle chat(s) start again on it{when}."),
        };
        if !busy.is_empty() {
            text.push_str(&format!(" {} finish what they are doing first, then start again on it when you are not looking at them.", busy.join(", ")));
        }
        send(webview, json!({ "type": "notice", "level": "info", "text": text }));
    }
}
