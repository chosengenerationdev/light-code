//! Acceptance tests: a codebase's Gherkin feature files, run with behave, and their results - per chat, so each
//! branch chat sees which features its changes broke and exactly which scenario and step.
//!
//! The load-bearing idea is that a result belongs to the *code it ran against*, not to a branch or a commit. Each
//! run records the feature's footprint - the feature file, the files coverage saw it execute, the step files that
//! match its steps (and what they import), behave's configuration - with a hash of each file's contents. A result
//! is reused in any chat whose files hash the same, so:
//!   - the main checkout runs every feature, and its results serve every branch chat;
//!   - a branch chat re-runs only features whose footprint it changed, and is told which files did it;
//!   - nothing depends on commits, so uncommitted edits count, and two branches with identical code share results.
//! A step file that newly matches a feature's steps, or a feature file that changed, also makes a result stale.
//!
//! Runs are behave in the chat's folder with Fire Code's environment, each feature its own process inside a job
//! object (Stop and timeouts end the whole tree), under `coverage run` when the environment has coverage.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
use std::fs;
use std::io::Read;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::gherkin::{self, Feature};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
/// Results kept per feature: enough for main and several branches to each find theirs.
const KEEP_PER_FEATURE: usize = 16;
/// Files that shape every behave run in a folder, when present at its top.
const CONFIG_FILES: [&str; 7] = ["behave.ini", ".behaverc", "setup.cfg", "tox.ini", "pyproject.toml", "requirements.txt", "requirements-dev.txt"];
/// Never part of a footprint: environments and caches.
const SKIP_DIRS: [&str; 12] = [".git", "node_modules", ".venv", "venv", "__pycache__", "site-packages", ".tox", ".mypy_cache", ".pytest_cache", "dist", "build", "target"];

pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

// ─── Settings ───────────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// The Python to run behave with; empty: the codebase's `.venv`, else `python` on PATH.
    pub python: String,
    /// More behave arguments, e.g. `--tags=~@wip -D env=test`.
    pub args: String,
    /// Features run at once. 1 unless the tests share no database, files or ports.
    pub parallel: u32,
    pub timeout_minutes: u32,
    /// Record each feature's code with coverage (when installed): exact re-run decisions, slower runs.
    pub coverage: bool,
    /// More files every feature depends on, relative to the codebase (globs allowed): data, config.
    pub shared: Vec<String>,
    /// Groups the user put features in by hand (asked for: "ways for user to manually group the features ... multiple
    /// level groupings too"): feature path -> group, levels joined by " / ". Shared by the codebase's chats.
    pub groups: BTreeMap<String, String>,
    /// A feature that could not run for a technical reason (no step definition, an import or a hook failing, behave not
    /// starting) is given to the chat's agent to fix - the tests, never the application - and run again (asked for).
    pub ask_agent_to_fix: bool,
    /// How many times in one run the agent is asked to fix the same features before Fire Code stops asking.
    pub fix_attempts: u32,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { python: String::new(), args: String::new(), parallel: 1, timeout_minutes: 30, coverage: true, shared: Vec::new(), groups: BTreeMap::new(), ask_agent_to_fix: true, fix_attempts: 2 }
    }
}

impl Settings {
    pub fn clean(mut self) -> Result<Settings, String> {
        self.python = self.python.trim().to_string();
        self.args = self.args.trim().to_string();
        if self.args.len() > 2000 {
            return Err("The extra behave arguments are too long.".into());
        }
        if self.args.contains('\n') {
            return Err("Put the extra behave arguments on one line.".into());
        }
        if !self.python.is_empty() && !Path::new(&self.python).is_absolute() && self.python.contains(['\\', '/']) {
            return Err("Give the Python as a full path, or just its name (python, py).".into());
        }
        self.parallel = self.parallel.clamp(1, 16);
        self.timeout_minutes = self.timeout_minutes.clamp(1, 240);
        self.fix_attempts = self.fix_attempts.min(5);
        self.shared = self.shared.iter().map(|s| s.trim().replace('\\', "/")).filter(|s| !s.is_empty()).take(50).collect();
        if let Some(bad) = self.shared.iter().find(|s| s.starts_with('/') || s.contains(':') || s.split('/').any(|p| p == "..")) {
            return Err(format!("\"{bad}\" must be a path inside the codebase, like data/*.csv."));
        }
        self.groups = std::mem::take(&mut self.groups)
            .into_iter()
            .map(|(path, group)| (path.trim().replace('\\', "/"), crate::gherkin::category_path(&group.chars().take(200).collect::<String>())))
            .filter(|(path, group)| !path.is_empty() && !group.is_empty())
            .take(5000)
            .collect();
        Ok(self)
    }
}

/// The extra arguments split as a command line would split them: spaces, with "double quotes" keeping one together.
pub fn split_args(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut current = String::new();
    let mut quoted = false;
    let mut any = false;
    for c in text.chars() {
        match c {
            '"' => {
                quoted = !quoted;
                any = true;
            }
            c if c.is_whitespace() && !quoted => {
                if any {
                    out.push(std::mem::take(&mut current));
                    any = false;
                }
            }
            c => {
                current.push(c);
                any = true;
            }
        }
    }
    if any {
        out.push(current);
    }
    out
}

// ─── Results ────────────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StepResult {
    pub line: usize,
    pub keyword: String,
    pub name: String,
    pub status: String,
    pub duration_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    /// Ran as part of the Background.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub background: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScenarioResult {
    /// behave's line: the scenario's, or for an outline the example row's.
    pub line: usize,
    pub name: String,
    pub status: String,
    pub duration_ms: u64,
    pub steps: Vec<StepResult>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    pub fingerprint: String,
    /// Every file the result depends on, relative with `/`, and its content hash when the run ended.
    pub files: BTreeMap<String, String>,
    /// "coverage" when the files came from what ran; "steps" when only from matching step definitions.
    pub mapping: String,
    pub ran_at: u64,
    pub duration_ms: u64,
    pub branch: String,
    pub commit: String,
    pub chat: String,
    /// Ran in the codebase's own folder on its main branch.
    pub main: bool,
    pub status: String,
    pub scenarios: Vec<ScenarioResult>,
    /// Only some scenarios were run in this version of the code (a single scenario's Run).
    #[serde(default)]
    pub partial: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub log: Option<String>,
    /// Why the feature could not really run - a technical problem with the tests, not a behaviour that failed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub technical: Option<String>,
}

fn norm_status(status: &str) -> String {
    match status {
        "passed" | "failed" | "skipped" | "undefined" | "untested" => status.to_string(),
        "error" | "hook_error" | "cleanup_error" => "failed".into(),
        "executing" | "pending" => "untested".into(),
        "" => "untested".into(),
        other => other.to_string(),
    }
}

fn error_text(value: Option<&Value>) -> Option<String> {
    match value? {
        Value::String(s) if !s.trim().is_empty() => Some(s.clone()),
        Value::Array(lines) => {
            let text = lines.iter().filter_map(Value::as_str).collect::<Vec<_>>().join("\n");
            (!text.trim().is_empty()).then_some(text)
        }
        _ => None,
    }
}

fn location_line(value: Option<&Value>) -> usize {
    value.and_then(Value::as_str).and_then(|l| l.rsplit(':').next()).and_then(|n| n.parse().ok()).unwrap_or(0)
}

/// What a scenario's steps add up to, when behave gave no status of its own.
fn worst(statuses: impl Iterator<Item = String>) -> String {
    let all: Vec<String> = statuses.collect();
    for s in ["failed", "undefined", "passed", "skipped"] {
        if all.iter().any(|x| x == s) {
            if s == "passed" && all.iter().any(|x| x == "untested") {
                return "untested".into();
            }
            return s.to_string();
        }
    }
    "untested".into()
}

/// behave's `-f json` output: features, each with elements (backgrounds and scenarios) holding steps.
pub fn parse_behave_json(text: &str) -> Result<Vec<ScenarioResult>, String> {
    let value: Value = serde_json::from_str(text.trim()).map_err(|e| format!("behave's results could not be read: {e}"))?;
    let features = value.as_array().ok_or("behave's results were not a list of features")?;
    let mut out = Vec::new();
    for feature in features {
        let mut background: Vec<StepResult> = Vec::new();
        for element in feature["elements"].as_array().into_iter().flatten() {
            let steps: Vec<StepResult> = element["steps"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|s| StepResult {
                    line: location_line(s.get("location")),
                    keyword: s["keyword"].as_str().unwrap_or("").trim().to_string(),
                    name: s["name"].as_str().unwrap_or("").to_string(),
                    status: norm_status(s["result"]["status"].as_str().unwrap_or("untested")),
                    duration_ms: (s["result"]["duration"].as_f64().unwrap_or(0.0) * 1000.0).round() as u64,
                    error: error_text(s["result"].get("error_message")),
                    background: false,
                })
                .collect();
            if element["type"].as_str() == Some("background") || element["keyword"].as_str() == Some("Background") {
                background = steps.into_iter().map(|s| StepResult { background: true, ..s }).collect();
                continue;
            }
            // Background steps belong to this scenario. behave 1.3 lists them inside it (without saying so); older
            // versions only in the background element.
            let mut all = Vec::new();
            for b in &background {
                if !steps.iter().any(|s| s.line == b.line) {
                    all.push(b.clone());
                }
            }
            all.extend(steps.into_iter().map(|s| StepResult { background: background.iter().any(|b| b.line == s.line), ..s }));
            let status = match element["status"].as_str() {
                Some(s) => norm_status(s),
                None => worst(all.iter().map(|s| s.status.clone())),
            };
            let error = error_text(element.get("error_message")).or_else(|| all.iter().find(|s| matches!(s.status.as_str(), "failed" | "undefined")).and_then(|s| s.error.clone()));
            out.push(ScenarioResult {
                line: location_line(element.get("location")),
                name: element["name"].as_str().unwrap_or("").to_string(),
                duration_ms: all.iter().map(|s| s.duration_ms).sum(),
                status,
                steps: all,
                error,
            });
        }
    }
    Ok(out)
}

/// A feature's status from its scenarios: failed, else passed, else skipped.
pub fn feature_status(scenarios: &[ScenarioResult]) -> String {
    if scenarios.is_empty() {
        return "skipped".into();
    }
    if scenarios.iter().any(|s| matches!(s.status.as_str(), "failed" | "undefined")) {
        "failed".into()
    } else if scenarios.iter().any(|s| s.status == "passed") {
        "passed".into()
    } else {
        "skipped".into()
    }
}

/// Error text that says the test could not run as written, not that the behaviour it checks is wrong.
const TECHNICAL_MARKERS: [&str; 9] = ["ModuleNotFoundError", "ImportError", "SyntaxError", "IndentationError", "NameError", "AmbiguousStep", "StepNotImplementedError", "ConfigError", "ParserError"];

/// Why a feature's run is a technical failure of the tests rather than a failing behaviour, or None. A failed
/// assertion is never technical; a timeout or a stop is not either (the cause could be the application).
pub fn technical_reason(scenarios: &[ScenarioResult], error: Option<&str>, log: &str) -> Option<String> {
    let first_line = |text: &str| text.lines().map(str::trim).filter(|l| !l.is_empty()).last().unwrap_or("").chars().take(300).collect::<String>();
    if let Some(error) = error {
        if error.starts_with("Stopped") {
            return None;
        }
        if scenarios.is_empty() {
            return Some(format!("behave did not run it: {}", first_line(error)));
        }
    }
    if let Some(line) = log.lines().find(|l| l.contains("HOOK-ERROR")) {
        return Some(format!("A hook in environment.py failed: {}", line.trim().chars().take(300).collect::<String>()));
    }
    let steps = || scenarios.iter().flat_map(|s| s.steps.iter());
    if let Some(step) = steps().find(|s| s.status == "undefined") {
        return Some(format!("A step has no definition: \"{} {}\" (line {})", step.keyword, step.name, step.line));
    }
    let errors = steps().filter_map(|s| s.error.as_deref()).chain(scenarios.iter().filter_map(|s| s.error.as_deref()));
    for text in errors {
        if text.contains("AssertionError") {
            continue;
        }
        if let Some(marker) = TECHNICAL_MARKERS.iter().find(|m| text.contains(*m)) {
            let line = text.lines().map(str::trim).find(|l| l.contains(marker)).unwrap_or(marker);
            return Some(line.chars().take(300).collect());
        }
    }
    // behave 1.3 gives a step that raised anything but an assertion the status "error" and puts the exception only in
    // its text output, not in the JSON (found running it).
    if let Some(line) = log.lines().map(str::trim).find(|l| TECHNICAL_MARKERS.iter().any(|m| l.starts_with(m) || l.contains(&format!("{m}:")))) {
        return Some(line.chars().take(300).collect());
    }
    None
}

// ─── The store ──────────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct StoreData {
    version: u32,
    features: BTreeMap<String, Vec<Record>>,
}

/// Results for one codebase, shared by all its chats: `<codebase dir>/acceptance/results.json`, written whole.
pub struct Store {
    dir: PathBuf,
    data: StoreData,
}

impl Store {
    pub fn load(dir: &Path) -> Store {
        let data = fs::read_to_string(dir.join("results.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
        Store { dir: dir.to_path_buf(), data }
    }
    pub fn dir(&self) -> &Path {
        &self.dir
    }
    pub fn records(&self, feature: &str) -> &[Record] {
        self.data.features.get(feature).map(Vec::as_slice).unwrap_or(&[])
    }
    /// Newest first; the oldest past `KEEP_PER_FEATURE` go, except the newest main result, and their logs with them.
    pub fn add(&mut self, feature: &str, record: Record) {
        let list = self.data.features.entry(feature.to_string()).or_default();
        // The same code run again from the same place replaces its older result; main's stays beside a branch's.
        list.retain(|r| r.fingerprint != record.fingerprint || r.partial != record.partial || r.main != record.main || r.branch != record.branch);
        list.insert(0, record);
        list.sort_by(|a, b| b.ran_at.cmp(&a.ran_at));
        let newest_main = list.iter().position(|r| r.main);
        let mut kept = Vec::new();
        for (i, r) in list.drain(..).enumerate() {
            if i < KEEP_PER_FEATURE || Some(i) == newest_main {
                kept.push(r);
            } else if let Some(log) = &r.log {
                let _ = fs::remove_file(self.dir.join("logs").join(log));
            }
        }
        *list = kept;
    }
    /// Every result of every feature, and their logs (the window's "Clear all results").
    pub fn forget_all(&mut self) {
        let features: Vec<String> = self.data.features.keys().cloned().collect();
        for feature in features {
            self.forget(&feature);
        }
    }
    pub fn forget(&mut self, feature: &str) {
        if let Some(list) = self.data.features.remove(feature) {
            for r in list {
                if let Some(log) = r.log {
                    let _ = fs::remove_file(self.dir.join("logs").join(log));
                }
            }
        }
    }
    pub fn save(&self) {
        let _ = fs::create_dir_all(&self.dir);
        self.data_version_save();
    }
    fn data_version_save(&self) {
        let file = self.dir.join("results.json");
        let temp = self.dir.join("results.json.tmp");
        let body = json!({ "version": 1, "features": self.data.features });
        if fs::write(&temp, body.to_string()).is_ok() && fs::rename(&temp, &file).is_err() {
            let _ = fs::copy(&temp, &file);
            let _ = fs::remove_file(&temp);
        }
    }
}

pub fn load_settings(dir: &Path) -> Settings {
    fs::read_to_string(dir.join("settings.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

pub fn save_settings(dir: &Path, settings: &Settings) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    let text = serde_json::to_string_pretty(settings).unwrap_or_default();
    fs::write(dir.join("settings.json"), text).map_err(|e| format!("Could not save the settings: {e}"))
}

// ─── Hashing ────────────────────────────────────────────────────────────────

/// Content hashes, remembered by modification time and size so a refresh costs a stat per file.
#[derive(Default)]
pub struct Hashes {
    known: HashMap<PathBuf, (SystemTime, u64, String)>,
}

pub const MISSING: &str = "missing";
/// A file that changed while the run was going: the result can never match it, so it is re-run.
pub const CHANGED_DURING_RUN: &str = "changed-during-run";

pub fn content_hash(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    // Line endings do not decide whether code changed: a worktree on another autocrlf setting is the same code.
    let mut start = 0;
    for (i, pair) in bytes.windows(2).enumerate() {
        if pair == b"\r\n" {
            hasher.update(&bytes[start..i]);
            start = i + 1;
        }
    }
    hasher.update(&bytes[start..]);
    hasher.finalize().iter().take(12).map(|b| format!("{b:02x}")).collect()
}

pub fn hash_file(hashes: &Mutex<Hashes>, path: &Path) -> String {
    let Ok(meta) = fs::metadata(path) else { return MISSING.into() };
    if !meta.is_file() {
        return MISSING.into();
    }
    let modified = meta.modified().unwrap_or(UNIX_EPOCH);
    if let Ok(known) = hashes.lock() {
        if let Some((m, s, h)) = known.known.get(path) {
            if *m == modified && *s == meta.len() {
                return h.clone();
            }
        }
    }
    let Ok(bytes) = fs::read(path) else { return MISSING.into() };
    let hash = content_hash(&bytes);
    if let Ok(mut known) = hashes.lock() {
        known.known.insert(path.to_path_buf(), (modified, meta.len(), hash.clone()));
    }
    hash
}

pub fn fingerprint(files: &BTreeMap<String, String>) -> String {
    let mut hasher = Sha256::new();
    for (path, hash) in files {
        hasher.update(path.as_bytes());
        hasher.update([0]);
        hasher.update(hash.as_bytes());
        hasher.update([b'\n']);
    }
    hasher.finalize().iter().take(12).map(|b| format!("{b:02x}")).collect()
}

// ─── Finding features and what they depend on ───────────────────────────────

fn rel(folder: &Path, path: &Path) -> Option<String> {
    let r = path.strip_prefix(folder).ok()?;
    Some(r.to_string_lossy().replace('\\', "/"))
}

fn git_lines(folder: &Path, args: &[&str]) -> Option<Vec<String>> {
    let output = Command::new("git").args(args).current_dir(folder).creation_flags(CREATE_NO_WINDOW).output().ok()?;
    if !output.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&output.stdout).split(['\0', '\n']).map(|s| s.trim().replace('\\', "/")).filter(|s| !s.is_empty()).collect())
}

fn walk(folder: &Path, at: &Path, depth: usize, keep: &dyn Fn(&str) -> bool, out: &mut Vec<String>) {
    if depth > 14 || out.len() > 20_000 {
        return;
    }
    let Ok(entries) = fs::read_dir(at) else { return };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let path = entry.path();
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_dir() {
            if name.starts_with('.') || SKIP_DIRS.iter().any(|s| s.eq_ignore_ascii_case(&name)) {
                continue;
            }
            walk(folder, &path, depth + 1, keep, out);
        } else if let Some(r) = rel(folder, &path) {
            if keep(&r) {
                out.push(r);
            }
        }
    }
}

/// Every `.feature` file: what git tracks or would track (so `.gitignore` holds), else a walk.
pub fn feature_files(folder: &Path) -> Vec<String> {
    let mut found = match git_lines(folder, &["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "*.feature"]) {
        Some(list) => list.into_iter().filter(|f| folder.join(f).is_file()).collect(),
        None => {
            let mut out = Vec::new();
            walk(folder, folder, 0, &|r| r.ends_with(".feature"), &mut out);
            out
        }
    };
    found.sort();
    found.dedup();
    found
}

/// Files the settings name as shared, globs expanded through git (or a walk).
pub fn shared_files(folder: &Path, patterns: &[String]) -> Vec<String> {
    if patterns.is_empty() {
        return Vec::new();
    }
    let mut args = vec!["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--"];
    args.extend(patterns.iter().map(String::as_str));
    match git_lines(folder, &args) {
        Some(list) => list,
        None => patterns.iter().filter(|p| !p.contains('*') && folder.join(p).is_file()).cloned().collect(),
    }
}

/// behave's base folder for a feature: the nearest folder at or above it holding `steps/`, within the codebase.
/// behave's `steps_dir` setting - `[behave]` in behave.ini, .behaverc, setup.cfg or tox.ini, `[tool.behave]` in
/// pyproject.toml - or "steps". A project that renamed its steps folder had none of its step code found.
pub fn steps_dir_name(folder: &Path) -> String {
    for (file, section) in [("behave.ini", "[behave]"), (".behaverc", "[behave]"), ("setup.cfg", "[behave]"), ("tox.ini", "[behave]"), ("pyproject.toml", "[tool.behave]")] {
        let Ok(text) = fs::read_to_string(folder.join(file)) else { continue };
        let mut inside = false;
        for line in text.lines() {
            let line = line.trim();
            if line.starts_with('[') {
                inside = line.eq_ignore_ascii_case(section);
                continue;
            }
            if !inside {
                continue;
            }
            let Some((key, value)) = line.split_once(['=', ':']) else { continue };
            if key.trim().replace('-', "_") == "steps_dir" {
                let value = value.split('#').next().unwrap_or("").trim().trim_matches(['"', '\'']).trim();
                if !value.is_empty() && !value.contains("..") {
                    return value.replace('\\', "/");
                }
            }
        }
    }
    "steps".into()
}

pub fn base_dir(folder: &Path, feature: &str) -> PathBuf {
    let steps = steps_dir_name(folder);
    let mut at = folder.join(feature);
    at.pop();
    loop {
        if at.join(&steps).is_dir() {
            return at;
        }
        if at == folder || !at.pop() || !at.starts_with(folder) {
            break;
        }
    }
    let mut own = folder.join(feature);
    own.pop();
    own
}

#[derive(Debug, Clone)]
pub struct StepDef {
    pub kind: String,
    pub pattern: Option<Regex>,
    pub file: String,
}

#[derive(Debug, Clone, Default)]
pub struct Library {
    pub defs: Vec<StepDef>,
    /// Files with a step pattern this view cannot read (a regex feature Rust lacks): every feature here depends on them.
    pub unreadable: Vec<String>,
    pub environment: Option<String>,
}

/// A Python string literal at the start of `text`: its value, with raw strings kept as written.
pub fn python_string(text: &str) -> Option<String> {
    let text = text.trim_start();
    let prefix_len = text.chars().take_while(|c| "rRuUbBfF".contains(*c)).count().min(2);
    let raw = text[..prefix_len].to_lowercase().contains('r');
    let rest = &text[prefix_len..];
    let quote = if rest.starts_with("'''") {
        "'''"
    } else if rest.starts_with("\"\"\"") {
        "\"\"\""
    } else if rest.starts_with('\'') {
        "'"
    } else if rest.starts_with('"') {
        "\""
    } else {
        return None;
    };
    let body = &rest[quote.len()..];
    let mut out = String::new();
    let mut chars = body.char_indices();
    while let Some((i, c)) = chars.next() {
        if body[i..].starts_with(quote) {
            return Some(out);
        }
        if c == '\\' {
            let Some((_, next)) = chars.next() else { break };
            if raw {
                out.push('\\');
                out.push(next);
            } else {
                match next {
                    'n' => out.push('\n'),
                    't' => out.push('\t'),
                    '\\' | '\'' | '"' => out.push(next),
                    other => {
                        out.push('\\');
                        out.push(other);
                    }
                }
            }
            continue;
        }
        out.push(c);
    }
    None
}

/// behave's default "parse" pattern as a regex: `{name}` and `{name:d}` fields, everything else literal.
pub fn parse_pattern(pattern: &str) -> String {
    let mut out = String::from("^");
    let mut chars = pattern.chars().peekable();
    let mut literal = String::new();
    while let Some(c) = chars.next() {
        match c {
            '{' if chars.peek() == Some(&'{') => {
                chars.next();
                literal.push('{');
            }
            '}' if chars.peek() == Some(&'}') => {
                chars.next();
                literal.push('}');
            }
            '{' => {
                out.push_str(&regex::escape(&literal));
                literal.clear();
                let mut field = String::new();
                for f in chars.by_ref() {
                    if f == '}' {
                        break;
                    }
                    field.push(f);
                }
                let kind = field.split_once(':').map(|(_, k)| k.trim()).unwrap_or("");
                out.push_str(match kind {
                    "d" => r"([-+]?\d+)",
                    "n" => r"([-+]?[\d,]+)",
                    "f" | "g" | "e" => r"([-+]?[\d.]+(?:[eE][-+]?\d+)?)",
                    "w" => r"(\w+)",
                    _ => "(.+?)",
                });
            }
            other => literal.push(other),
        }
    }
    out.push_str(&regex::escape(&literal));
    out.push('$');
    out
}

fn decorator(line: &str) -> Option<(String, &str)> {
    let line = line.trim_start().strip_prefix('@')?;
    let line = line.strip_prefix("behave.").unwrap_or(line);
    for word in ["given", "when", "then", "step"] {
        let lower = line.get(..word.len()).map(str::to_lowercase);
        if lower.as_deref() == Some(word) {
            if let Some(rest) = line[word.len()..].strip_prefix('(') {
                return Some((word.to_string(), rest));
            }
        }
    }
    None
}

/// Step definitions in one Python file, with the matcher each was written under.
pub fn read_step_file(text: &str, file: &str) -> (Vec<StepDef>, bool) {
    let mut defs = Vec::new();
    let mut unreadable = false;
    let mut matcher = "parse".to_string();
    let lines: Vec<&str> = text.lines().collect();
    for (i, line) in lines.iter().enumerate() {
        let trimmed = line.trim();
        for call in ["use_step_matcher(", "step_matcher("] {
            if let Some(at) = trimmed.find(call) {
                if let Some(name) = python_string(&trimmed[at + call.len()..]) {
                    matcher = name;
                }
            }
        }
        let Some((kind, rest)) = decorator(trimmed) else { continue };
        let literal = python_string(rest).or_else(|| lines.get(i + 1).and_then(|next| python_string(next)));
        let Some(raw) = literal else {
            unreadable = true;
            continue;
        };
        let source = if matcher == "re" {
            let r = raw.trim_start_matches('^').trim_end_matches('$');
            format!("^(?:{r})$")
        } else {
            parse_pattern(&raw)
        };
        let pattern = Regex::new(&source).ok();
        unreadable |= pattern.is_none();
        defs.push(StepDef { kind, pattern, file: file.to_string() });
    }
    (defs, unreadable)
}

pub fn load_library(folder: &Path, base: &Path) -> Library {
    let mut library = Library::default();
    let mut files = Vec::new();
    walk(folder, &base.join(steps_dir_name(folder)), 0, &|r| r.ends_with(".py"), &mut files);
    files.sort();
    for file in &files {
        let Ok(text) = fs::read_to_string(folder.join(file)) else { continue };
        let (defs, unreadable) = read_step_file(&text, file);
        if unreadable {
            library.unreadable.push(file.clone());
        }
        library.defs.extend(defs);
    }
    /*
     * Step definitions kept in a shared module the steps folder imports (`from tests.step_library import *`): behave
     * registers them when it loads the steps folder, so a feature whose steps are defined there depends on that module.
     * Reported: the Depends tab listed only pyproject.toml and the feature, because only the steps folder was read.
     */
    let start: BTreeSet<String> = files.iter().cloned().collect();
    for file in import_closure(folder, base, &start) {
        if start.contains(&file) || !file.ends_with(".py") {
            continue;
        }
        let Ok(text) = fs::read_to_string(folder.join(&file)) else { continue };
        let (defs, unreadable) = read_step_file(&text, &file);
        if defs.is_empty() {
            continue;
        }
        if unreadable {
            library.unreadable.push(file.clone());
        }
        library.defs.extend(defs);
    }
    let env = base.join("environment.py");
    if env.is_file() {
        library.environment = rel(folder, &env);
    }
    library
}

/// Each step a feature will run, as behave will see it: outlines filled with every example row.
fn step_texts(feature: &Feature) -> Vec<(usize, String, String)> {
    let mut out: Vec<(usize, String, String)> = feature.background.iter().map(|s| (s.line, s.kind.clone(), s.text.clone())).collect();
    for scenario in &feature.scenarios {
        let rows: Vec<(&Vec<String>, &Vec<String>)> = scenario.examples.iter().flat_map(|e| e.rows.iter().map(move |r| (&e.header, &r.cells))).collect();
        for step in &scenario.steps {
            if scenario.outline && !rows.is_empty() {
                for (header, cells) in &rows {
                    out.push((step.line, step.kind.clone(), gherkin::fill(&step.text, header, cells)));
                }
            } else if !scenario.outline {
                out.push((step.line, step.kind.clone(), step.text.clone()));
            }
        }
    }
    out
}

/// The step files a feature's steps match, and the steps nothing matches (line, text).
pub fn match_steps(library: &Library, feature: &Feature) -> (BTreeSet<String>, Vec<(usize, String)>) {
    let mut files = BTreeSet::new();
    let mut undefined: Vec<(usize, String)> = Vec::new();
    for (line, kind, text) in step_texts(feature) {
        let mut matched = false;
        for def in &library.defs {
            if def.kind != "step" && def.kind != kind {
                continue;
            }
            if def.pattern.as_ref().map(|p| p.is_match(&text)).unwrap_or(false) {
                files.insert(def.file.clone());
                matched = true;
            }
        }
        if !matched && library.unreadable.is_empty() && !undefined.iter().any(|(l, _)| *l == line) {
            undefined.push((line, text));
        }
    }
    files.extend(library.unreadable.iter().cloned());
    if let Some(env) = &library.environment {
        files.insert(env.clone());
    }
    (files, undefined)
}

/// Modules a Python file imports: (leading dots, module, names imported from it).
pub fn python_imports(text: &str) -> Vec<(usize, String, Vec<String>)> {
    let mut out = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if let Some(rest) = line.strip_prefix("import ") {
            for part in rest.split(',') {
                let module = part.split_whitespace().next().unwrap_or("").to_string();
                if !module.is_empty() {
                    out.push((0, module, Vec::new()));
                }
            }
        } else if let Some(rest) = line.strip_prefix("from ") {
            let Some((module, names)) = rest.split_once(" import ") else { continue };
            let module = module.trim();
            let dots = module.chars().take_while(|c| *c == '.').count();
            let names: Vec<String> = names
                .trim_matches(['(', ')', ' '])
                .split(',')
                .filter_map(|n| n.split_whitespace().next())
                .filter(|n| *n != "*" && !n.is_empty())
                .map(String::from)
                .collect();
            out.push((dots, module[dots..].to_string(), names));
        }
    }
    out
}

fn module_file(root: &Path, module: &str) -> Option<PathBuf> {
    if module.is_empty() {
        let init = root.join("__init__.py");
        return init.is_file().then_some(init);
    }
    let base = module.split('.').fold(root.to_path_buf(), |p, part| p.join(part));
    let file = base.with_extension("py");
    if file.is_file() {
        return Some(file);
    }
    let init = base.join("__init__.py");
    init.is_file().then_some(init)
}

/// Every file inside the codebase that `start` imports, directly or through others (capped).
pub fn import_closure(folder: &Path, base: &Path, start: &BTreeSet<String>) -> BTreeSet<String> {
    let roots: Vec<PathBuf> = [folder.to_path_buf(), folder.join("src"), base.to_path_buf(), base.join("steps")].into_iter().filter(|r| r.is_dir()).collect();
    let mut seen: BTreeSet<String> = start.clone();
    let mut queue: VecDeque<String> = start.iter().cloned().collect();
    while let Some(file) = queue.pop_front() {
        if seen.len() > 400 {
            break;
        }
        let path = folder.join(&file);
        let Ok(text) = fs::read_to_string(&path) else { continue };
        let own_dir = path.parent().map(Path::to_path_buf).unwrap_or_else(|| folder.to_path_buf());
        for (dots, module, names) in python_imports(&text) {
            let mut candidates = Vec::new();
            let search: Vec<PathBuf> = if dots > 0 {
                let mut d = own_dir.clone();
                for _ in 1..dots {
                    d.pop();
                }
                vec![d]
            } else {
                let mut r = roots.clone();
                r.push(own_dir.clone());
                r
            };
            for root in &search {
                if let Some(f) = module_file(root, &module) {
                    candidates.push(f);
                }
                for name in &names {
                    let sub = if module.is_empty() { name.clone() } else { format!("{module}.{name}") };
                    if let Some(f) = module_file(root, &sub) {
                        candidates.push(f);
                    }
                }
            }
            for c in candidates {
                if let Some(r) = rel(folder, &c) {
                    if !r.split('/').any(|p| SKIP_DIRS.contains(&p)) && seen.insert(r.clone()) {
                        queue.push_back(r);
                    }
                }
            }
        }
    }
    seen
}

/// The files coverage saw executed, relative to the codebase: its own code, never environments.
pub fn coverage_files(json_text: &str, folder: &Path) -> Vec<String> {
    coverage_lines(json_text, folder).into_keys().collect()
}

/// Each executed file of the codebase, with the lines executed.
pub fn coverage_lines(json_text: &str, folder: &Path) -> BTreeMap<String, BTreeSet<u64>> {
    let Ok(value) = serde_json::from_str::<Value>(json_text) else { return BTreeMap::new() };
    let mut out = BTreeMap::new();
    for (name, data) in value["files"].as_object().into_iter().flatten() {
        let lines: BTreeSet<u64> = data["executed_lines"].as_array().into_iter().flatten().filter_map(Value::as_u64).collect();
        let covered = data["summary"]["covered_lines"].as_u64().unwrap_or(lines.len() as u64);
        if covered == 0 {
            continue;
        }
        let path = Path::new(name);
        let full = if path.is_absolute() { path.to_path_buf() } else { folder.join(path) };
        let Some(r) = rel(folder, &full).or_else(|| {
            // Same folder in another letter case.
            let lower = full.to_string_lossy().to_lowercase();
            let root = folder.to_string_lossy().to_lowercase();
            lower.strip_prefix(&root).map(|r| full.to_string_lossy()[full.to_string_lossy().len() - r.len()..].trim_start_matches(['\\', '/']).replace('\\', "/"))
        }) else {
            continue;
        };
        if r.is_empty() || r.split('/').any(|p| SKIP_DIRS.iter().any(|s| s.eq_ignore_ascii_case(p))) {
            continue;
        }
        out.insert(r, lines);
    }
    out
}

/// The files a feature's run executed beyond what merely loading the steps executes. behave imports every step
/// module for every run, so everything they import runs its top level whichever feature it is: counting that would
/// tie every feature to every shared module, and one change would re-run them all. `loading` is what a dry run
/// (`behave --dry-run`) executed - imports only, no steps.
pub fn beyond_loading(ran: &BTreeMap<String, BTreeSet<u64>>, loading: &BTreeMap<String, BTreeSet<u64>>) -> BTreeSet<String> {
    ran.iter()
        .filter(|(file, lines)| match loading.get(*file) {
            None => true,
            Some(base) => lines.iter().any(|l| !base.contains(l)),
        })
        .map(|(file, _)| file.clone())
        .collect()
}

/// What a feature depends on before anything runs: the feature file, matching step files and what they import,
/// behave's configuration, and the files named as shared.
pub fn static_footprint(folder: &Path, feature_path: &str, feature: &Feature, libraries: &mut HashMap<PathBuf, Library>, shared: &[String]) -> (BTreeSet<String>, Vec<(usize, String)>) {
    let base = base_dir(folder, feature_path);
    let library = libraries.entry(base.clone()).or_insert_with(|| load_library(folder, &base));
    let (steps, undefined) = match_steps(library, feature);
    let mut files = import_closure(folder, &base, &steps);
    files.insert(feature_path.to_string());
    for c in CONFIG_FILES {
        if folder.join(c).is_file() {
            files.insert(c.to_string());
        }
    }
    files.extend(shared.iter().cloned());
    (files, undefined)
}

// ─── Which result holds here ────────────────────────────────────────────────

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub path: String,
    /// "changed", "missing", or "new" (a file it now depends on that the result did not).
    pub why: String,
}

pub enum Standing<'a> {
    /// A result whose files all hash the same here.
    Current(&'a Record),
    /// Results exist but none matches: the one shown, and what differs from it.
    Stale(&'a Record, Vec<Change>),
    NeverRun,
}

/// Which stored result holds in a folder. `hash` answers a relative path's hash here; `required` is what the
/// feature depends on now (a file it newly depends on makes a result stale). Prefers, when stale, this branch's
/// newest result, then main's, then the newest.
pub fn standing<'a>(records: &'a [Record], required: &BTreeSet<String>, branch: &str, hash: &mut dyn FnMut(&str) -> String) -> Standing<'a> {
    if records.is_empty() {
        return Standing::NeverRun;
    }
    let mut here: HashMap<String, String> = HashMap::new();
    let mut lookup = |p: &str, here: &mut HashMap<String, String>| -> String {
        if let Some(h) = here.get(p) {
            return h.clone();
        }
        let h = hash(p);
        here.insert(p.to_string(), h.clone());
        h
    };
    for record in records {
        if record.partial {
            continue;
        }
        let complete = required.iter().all(|r| record.files.contains_key(r));
        if complete && record.files.iter().all(|(p, h)| h != CHANGED_DURING_RUN && *h == lookup(p, &mut here)) {
            return Standing::Current(record);
        }
    }
    // A partial run of the very same code still says something about the scenarios it ran.
    if let Some(partial) = records.iter().find(|r| r.partial && r.files.iter().all(|(p, h)| *h == lookup(p, &mut here)) && required.iter().all(|r2| r.files.contains_key(r2))) {
        return Standing::Current(partial);
    }
    let shown = records
        .iter()
        .find(|r| !r.partial && r.branch == branch && !branch.is_empty())
        .or_else(|| records.iter().find(|r| r.main && !r.partial))
        .unwrap_or(&records[0]);
    let mut changes = Vec::new();
    for (p, h) in &shown.files {
        let now = lookup(p, &mut here);
        if now == MISSING && h != MISSING {
            changes.push(Change { path: p.clone(), why: "missing".into() });
        } else if *h != now {
            changes.push(Change { path: p.clone(), why: "changed".into() });
        }
    }
    for r in required {
        if !shown.files.contains_key(r) {
            changes.push(Change { path: r.clone(), why: "new".into() });
        }
    }
    Standing::Stale(shown, changes)
}

// ─── The chat ───────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatInfo {
    pub key: String,
    pub codebase: String,
    pub name: String,
    pub folder: PathBuf,
    /// The codebase's own folder (its `.venv` serves branch folders too).
    pub main_folder: PathBuf,
    pub branch: String,
    pub default_branch: String,
    pub is_main: bool,
    pub commit: String,
}

pub fn read_chat(key: &str, codebase: &str, name: &str, folder: &Path, main_folder: &Path) -> ChatInfo {
    let one = |args: &[&str]| git_lines(folder, args).and_then(|l| l.into_iter().next()).unwrap_or_default();
    let branch = one(&["rev-parse", "--abbrev-ref", "HEAD"]);
    let commit = one(&["rev-parse", "--short", "HEAD"]);
    let default_branch = crate::branches::list(main_folder).ok().and_then(|b| b.default_branch).unwrap_or_default();
    let same_folder = folder.to_string_lossy().trim_end_matches(['\\', '/']).eq_ignore_ascii_case(main_folder.to_string_lossy().trim_end_matches(['\\', '/']));
    let is_main = same_folder && !branch.is_empty() && (branch == default_branch || (default_branch.is_empty() && matches!(branch.as_str(), "main" | "master")));
    ChatInfo { key: key.into(), codebase: codebase.into(), name: name.into(), folder: folder.into(), main_folder: main_folder.into(), branch, default_branch, is_main, commit }
}

/// An environment folder's interpreter, or the path itself when it already names one.
fn interpreter_in(path: &Path) -> Option<PathBuf> {
    if path.is_file() {
        return Some(path.to_path_buf());
    }
    [path.join("Scripts").join("python.exe"), path.join("python.exe")].into_iter().find(|p| p.is_file())
}

/// `python.venvPath` from the codebase's Light Code settings: this codebase's own (under `workspaces`) first,
/// then the general one. A relative path is the codebase's folder's.
pub fn configured_venv(config_file: &Path, workspace: &Path) -> Option<PathBuf> {
    let text = std::fs::read_to_string(config_file).ok()?;
    let config: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
    let fold = |s: &str| s.trim_end_matches(['\\', '/']).replace('/', "\\").to_lowercase();
    let here = fold(&workspace.to_string_lossy());
    let own = config.get("workspaces").and_then(|w| w.as_object()).and_then(|w| w.iter().find(|(k, _)| fold(k) == here).map(|(_, v)| v.clone()));
    let venv = [own.as_ref(), Some(&config)].into_iter().flatten().find_map(|c| c.get("python")?.get("venvPath")?.as_str().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string))?;
    let path = PathBuf::from(&venv);
    interpreter_in(&if path.is_absolute() { path } else { workspace.join(path) })
}

/// The Python behave runs with: the setting, else a `.venv`/`venv` in the chat's folder, else Light Code's
/// `python.venvPath`, else a `.venv`/`venv` in the codebase's own folder (branch folders have none of their own),
/// else `python` on PATH.
pub fn python_for(settings: &Settings, chat: &ChatInfo, configured: Option<&Path>) -> PathBuf {
    if !settings.python.is_empty() {
        return PathBuf::from(&settings.python);
    }
    let local = |root: &Path| [".venv", "venv"].iter().map(|v| root.join(v).join("Scripts").join("python.exe")).find(|p| p.is_file());
    local(&chat.folder).or_else(|| configured.map(Path::to_path_buf)).or_else(|| local(&chat.main_folder)).unwrap_or_else(|| PathBuf::from("python"))
}

/// Every Python this machine offers for the chat, with where it was found: the folders' environments, Light
/// Code's setting, the Python launcher's list (`py -0p`) and `python` on PATH. Not probed here.
pub fn python_candidates(chat: &ChatInfo, configured: Option<&Path>) -> Vec<(PathBuf, String)> {
    let mut found: Vec<(PathBuf, String)> = Vec::new();
    let same_folder = chat.folder == chat.main_folder;
    for (root, whose) in [(&chat.folder, if same_folder { "This codebase's" } else { "This branch folder's" }), (&chat.main_folder, "The main checkout's")] {
        for venv in [".venv", "venv"] {
            let p = root.join(venv).join("Scripts").join("python.exe");
            if p.is_file() {
                found.push((p, format!("{whose} {venv}")));
            }
        }
    }
    if let Some(p) = configured {
        found.push((p.to_path_buf(), "Light Code's Python setting (python.venvPath)".into()));
    }
    let listed = Command::new("py").arg("-0p").creation_flags(CREATE_NO_WINDOW).stdin(Stdio::null()).output();
    if let Ok(out) = listed {
        for line in String::from_utf8_lossy(&out.stdout).lines() {
            // " -V:3.12 *        C:\Python312\python.exe" - the path starts at its drive letter.
            let line = line.trim();
            let Some(colon) = line.find(":\\") else { continue };
            let Some(at) = colon.checked_sub(1) else { continue };
            let path = line[at..].trim();
            let version = line.split_whitespace().next().unwrap_or("").trim_start_matches("-V:").trim_start_matches('-');
            if path.to_ascii_lowercase().ends_with(".exe") && Path::new(path).is_file() {
                found.push((PathBuf::from(path), format!("Installed Python {version}")));
            }
        }
    }
    found.push((PathBuf::from("python"), "python on PATH".into()));
    let mut seen = HashSet::new();
    found.retain(|(p, _)| seen.insert(p.to_string_lossy().to_lowercase()));
    found
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Probe {
    pub ok: bool,
    pub behave: bool,
    pub coverage: bool,
    pub version: String,
    /// The interpreter that answered (`sys.executable`): where `python` on PATH really is.
    pub executable: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

pub struct Env {
    pub vars: Vec<(String, String)>,
    pub path: Option<String>,
}

fn python_command(python: &Path, folder: &Path, env: &Env) -> Command {
    let mut command = Command::new(python);
    command.current_dir(folder).creation_flags(CREATE_NO_WINDOW);
    for (k, v) in &env.vars {
        command.env(k, v);
    }
    if let Some(path) = &env.path {
        command.env("PATH", path);
    }
    command.env("PYTHONIOENCODING", "utf-8").env("PYTHONUNBUFFERED", "1");
    command
}

/// Whether behave and coverage are installed in that Python - asked once, without importing either.
pub fn probe(python: &Path, folder: &Path, env: &Env) -> Probe {
    let script = "import sys, importlib.util as u\nprint('LC-PROBE', int(u.find_spec('behave') is not None), int(u.find_spec('coverage') is not None), sys.version.split()[0], sys.executable)";
    let output = python_command(python, folder, env).args(["-c", script]).stdin(Stdio::null()).output();
    match output {
        Err(e) => Probe { error: Some(format!("{} could not be started: {e}. Set the Python in the settings (⚙).", python.display())), ..Probe::default() },
        Ok(out) => {
            let text = String::from_utf8_lossy(&out.stdout);
            match text.lines().find_map(|l| l.strip_prefix("LC-PROBE ")) {
                Some(rest) => {
                    let parts: Vec<&str> = rest.splitn(4, ' ').collect();
                    let behave = parts.first() == Some(&"1");
                    Probe {
                        ok: true,
                        behave,
                        coverage: parts.get(1) == Some(&"1"),
                        version: parts.get(2).unwrap_or(&"").to_string(),
                        executable: parts.get(3).unwrap_or(&"").trim().to_string(),
                        error: (!behave).then(|| format!("behave is not installed for {}. Install it there (pip install behave), or choose another Python in the settings (⚙).", python.display())),
                    }
                }
                None => Probe { error: Some(format!("{} did not run: {}", python.display(), String::from_utf8_lossy(&out.stderr).lines().last().unwrap_or("no output"))), ..Probe::default() },
            }
        }
    }
}

// ─── The view ───────────────────────────────────────────────────────────────

fn scenario_view(scenario: &gherkin::Scenario, results: &[ScenarioResult]) -> Value {
    let rows: Vec<(usize, Vec<String>)> = scenario.examples.iter().flat_map(|e| e.rows.iter().map(|r| (r.line, r.cells.clone()))).collect();
    let mine: Vec<&ScenarioResult> = results.iter().filter(|r| r.line == scenario.line || rows.iter().any(|(l, _)| *l == r.line)).collect();
    let runs: Vec<Value> = mine
        .iter()
        .map(|r| {
            let row = rows.iter().find(|(l, _)| *l == r.line).map(|(_, c)| c.clone());
            json!({ "line": r.line, "name": r.name, "status": r.status, "durationMs": r.duration_ms, "steps": r.steps, "error": r.error, "row": row })
        })
        .collect();
    let status = if mine.is_empty() {
        None
    } else if mine.iter().any(|r| matches!(r.status.as_str(), "failed" | "undefined")) {
        Some("failed")
    } else if mine.iter().any(|r| r.status == "untested") {
        Some("untested")
    } else if mine.iter().all(|r| r.status == "skipped") {
        Some("skipped")
    } else {
        Some("passed")
    };
    json!({
        "line": scenario.line, "keyword": scenario.keyword, "name": scenario.name, "tags": scenario.tags, "description": scenario.description,
        "outline": scenario.outline, "rule": scenario.rule, "steps": scenario.steps, "examples": scenario.examples,
        "status": status, "runs": runs,
    })
}

pub struct ViewInput<'a> {
    pub chat: &'a ChatInfo,
    pub settings: &'a Settings,
    pub store: &'a Mutex<Store>,
    pub hashes: &'a Mutex<Hashes>,
    pub probe: Option<&'a Probe>,
    pub python: &'a Path,
}

/// Everything the window shows for one chat.
pub fn compute_view(input: &ViewInput) -> Value {
    let folder = &input.chat.folder;
    let files = feature_files(folder);
    let shared = shared_files(folder, &input.settings.shared);
    let mut libraries: HashMap<PathBuf, Library> = HashMap::new();
    let mut features = Vec::new();
    let mut totals: BTreeMap<String, usize> = BTreeMap::new();
    for path in &files {
        let text = fs::read_to_string(folder.join(path)).unwrap_or_default();
        let parsed = gherkin::parse(&text);
        let (required, undefined) = static_footprint(folder, path, &parsed, &mut libraries, &shared);
        let records: Vec<Record> = input.store.lock().map(|s| s.records(path).to_vec()).unwrap_or_default();
        let mut hash = |p: &str| hash_file(input.hashes, &folder.join(p));
        let (status, shown, changes) = match standing(&records, &required, &input.chat.branch, &mut hash) {
            Standing::Current(r) => (if r.partial { "partial".to_string() } else { r.status.clone() }, Some(r.clone()), Vec::new()),
            Standing::Stale(r, changes) => ("stale".to_string(), Some(r.clone()), changes),
            Standing::NeverRun => ("notRun".to_string(), None, Vec::new()),
        };
        *totals.entry(status.clone()).or_default() += 1;
        let results = shown.as_ref().map(|r| r.scenarios.clone()).unwrap_or_default();
        let scenarios: Vec<Value> = parsed.scenarios.iter().map(|s| scenario_view(s, &results)).collect();
        let depends: Vec<Value> = {
            let mut all: BTreeSet<String> = required.clone();
            if let Some(r) = &shown {
                all.extend(r.files.keys().cloned());
            }
            all.into_iter()
                .map(|p| {
                    let change = changes.iter().find(|c| c.path == p).map(|c| c.why.clone());
                    // "steps": known before running (the feature, its step files and imports, config); "ran": coverage saw it run.
                    let from = if required.contains(&p) { "steps" } else { "ran" };
                    json!({ "path": p, "change": change, "from": from })
                })
                .collect()
        };
        features.push(json!({
            "category": parsed.category, "group": input.settings.groups.get(path),
            "path": path, "name": if parsed.name.is_empty() { path.rsplit('/').next().unwrap_or(path).to_string() } else { parsed.name.clone() },
            "line": parsed.line, "tags": parsed.tags, "description": parsed.description, "background": parsed.background,
            "problems": parsed.problems, "status": status, "scenarios": scenarios,
            "undefined": undefined.iter().map(|(l, t)| json!({ "line": l, "text": t })).collect::<Vec<_>>(),
            "changes": changes, "depends": depends,
            "result": shown.as_ref().map(|r| json!({
                "ranAt": r.ran_at, "durationMs": r.duration_ms, "branch": r.branch, "commit": r.commit, "chat": r.chat, "main": r.main,
                "mapping": r.mapping, "error": r.error, "log": r.log, "partial": r.partial, "status": r.status, "technical": r.technical,
                "here": r.branch == input.chat.branch && !r.main,
            })),
        }));
    }
    let unfinished = input.store.lock().ok().and_then(|s| unfinished(&s, &input.chat.key)).map(|(left, started, total)| json!({ "items": left, "startedAt": started, "total": total }));
    json!({
        "type": "view",
        "unfinished": unfinished,
        "chat": input.chat,
        "features": features,
        "totals": totals,
        "settings": input.settings,
        "python": input.python.to_string_lossy(),
        "probe": input.probe,
        "at": now_ms(),
    })
}

// ─── Asking the agent ───────────────────────────────────────────────────────

/// What changed in a chat's folder against the main branch: committed on the branch since it left main, plus
/// uncommitted and new files. Empty when git cannot say.
pub fn changed_since_main(folder: &Path, main_folder: &Path) -> Vec<String> {
    let base = crate::branches::list(main_folder).ok().and_then(|b| b.default_branch).unwrap_or_else(|| "main".into());
    let mut out: BTreeSet<String> = BTreeSet::new();
    for start in [format!("origin/{base}"), base.clone()] {
        if let Some(fork) = git_lines(folder, &["merge-base", "HEAD", &start]).and_then(|l| l.into_iter().next()) {
            out.extend(git_lines(folder, &["diff", "--name-only", "-z", &fork]).unwrap_or_default());
            break;
        }
    }
    out.extend(git_lines(folder, &["diff", "--name-only", "-z", "HEAD"]).unwrap_or_default());
    out.extend(git_lines(folder, &["ls-files", "-z", "--others", "--exclude-standard"]).unwrap_or_default());
    out.into_iter().collect()
}

/// The question "Ask the agent" puts in the chat's message box: what changed, every feature with its status, and
/// what the mapping already decided - so the agent judges the rest (shared code read rather than run: config,
/// SQL, templates, data) and says which features to run. It does not run them; the user does, from the window.
pub fn impact_question(folder: &Path, main_folder: &Path, features: &[(String, String, String)]) -> String {
    let changed = changed_since_main(folder, main_folder);
    let mut lines = vec![
        "Which of our acceptance-test features could the changes in this folder affect?".to_string(),
        String::new(),
        format!("Changed compared with the main branch ({} file(s)):", changed.len()),
    ];
    if changed.is_empty() {
        lines.push("- (git reports none - look at the working folder yourself)".into());
    }
    lines.extend(changed.iter().take(200).map(|c| format!("- {c}")));
    if changed.len() > 200 {
        lines.push(format!("- and {} more", changed.len() - 200));
    }
    lines.push(String::new());
    lines.push("The feature files (behave), with what Fire Code knows now:".into());
    for (path, name, status) in features {
        let word = match status.as_str() {
            "stale" => "already marked to re-run: code it ran changed",
            "notRun" => "never run",
            "failed" | "error" => "failing",
            "passed" => "passing, and nothing it ran has changed",
            other => other,
        };
        lines.push(format!("- {path} ({name}) - {word}"));
    }
    lines.push(String::new());
    lines.push(
        "Fire Code re-runs a feature when a file it executed (recorded with coverage) or its step definitions changed. \
         Look for what that misses: shared libraries or helpers reached in ways a run may not have touched, configuration, \
         SQL, templates, fixtures and data files the features read rather than execute. Read the changed files and the \
         relevant step definitions, then list the feature files that should be run and why, most likely first. \
         Do not run them - I will run them from the acceptance tests window."
            .into(),
    );
    lines.join("\n")
}

// ─── Running ────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunItem {
    pub path: String,
    /// One scenario, or one example row of an outline.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line: Option<usize>,
}

pub struct RunRequest {
    /// The environment's coverage can use Python 3.12's low-overhead monitoring (`COVERAGE_CORE=sysmon`).
    pub fast_coverage: bool,
    pub chat: ChatInfo,
    pub items: Vec<RunItem>,
    pub settings: Settings,
    pub python: PathBuf,
    pub env: Env,
    pub coverage: bool,
}

/// What a run says while it goes, for the window.
pub trait Progress: Send + Sync {
    fn started(&self, path: &str);
    fn finished(&self, path: &str, status: &str);
}

pub struct Outcome {
    /// Features that could not run for a technical reason, with it.
    pub technical: Vec<(String, String)>,
    pub passed: usize,
    pub failed: usize,
    pub other: usize,
    pub stopped: bool,
    pub failed_names: Vec<String>,
}

fn tail(path: &Path, max: usize) -> String {
    let mut text = String::new();
    if let Ok(mut f) = fs::File::open(path) {
        let mut bytes = Vec::new();
        let _ = f.read_to_end(&mut bytes);
        let start = bytes.len().saturating_sub(max);
        text = String::from_utf8_lossy(&bytes[start..]).into_owned();
    }
    text
}

fn safe_name(text: &str) -> String {
    text.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect()
}

/// One feature (or one scenario of it) run with behave; its result recorded in the store.
#[allow(clippy::too_many_arguments)]
fn run_one(req: &RunRequest, item: &RunItem, work: &Path, store: &Mutex<Store>, hashes: &Mutex<Hashes>, cancel: &AtomicBool, loading: &Mutex<HashMap<PathBuf, BTreeMap<String, BTreeSet<u64>>>>) -> (String, Option<String>) {
    let folder = &req.chat.folder;
    let _ = fs::create_dir_all(work);
    let started = Instant::now();
    let start_time = SystemTime::now();
    let result_file = work.join("result.json");
    let cov_data = work.join("coverage.data");
    let rc = work.join("coveragerc");
    let log_file = work.join("output.log");
    let target = match item.line {
        Some(line) => format!("{}:{line}", item.path),
        None => item.path.clone(),
    };
    let mut command = python_command(&req.python, folder, &req.env);
    if req.coverage {
        // Our own settings file, so a project's .coveragerc (parallel mode, other sources) cannot change where data goes.
        let _ = fs::write(&rc, "[run]\nbranch = False\n");
        command.arg("-m").arg("coverage").arg("run").arg(format!("--rcfile={}", rc.display())).arg(format!("--data-file={}", cov_data.display())).arg(format!("--source={}", folder.display()));
        if req.fast_coverage {
            command.env("COVERAGE_CORE", "sysmon");
        }
    }
    command.arg("-m").arg("behave").arg(&target).args(["-f", "json", "-o"]).arg(&result_file).args(["-f", "plain", "--no-color"]).args(split_args(&req.settings.args));
    let log = fs::File::create(&log_file);
    let (out, err) = match log.as_ref().map(|f| (f.try_clone(), f.try_clone())) {
        Ok((Ok(a), Ok(b))) => (Stdio::from(a), Stdio::from(b)),
        _ => (Stdio::null(), Stdio::null()),
    };
    let mut error: Option<String> = None;
    match command.stdin(Stdio::null()).stdout(out).stderr(err).spawn() {
        Err(e) => error = Some(format!("{} could not be started: {e}", req.python.display())),
        Ok(mut child) => {
            let job = crate::host::Job::for_child(&child);
            let deadline = started + Duration::from_secs(req.settings.timeout_minutes as u64 * 60);
            loop {
                match child.try_wait() {
                    Ok(Some(_)) => break,
                    Ok(None) => {}
                    Err(_) => break,
                }
                if cancel.load(Ordering::Relaxed) {
                    if let Some(job) = &job {
                        job.terminate();
                    }
                    let _ = child.kill();
                    let _ = child.wait();
                    error = Some("Stopped.".into());
                    break;
                }
                if Instant::now() > deadline {
                    if let Some(job) = &job {
                        job.terminate();
                    }
                    let _ = child.kill();
                    let _ = child.wait();
                    error = Some(format!("Stopped after {} minutes (the limit in the settings).", req.settings.timeout_minutes));
                    break;
                }
                std::thread::sleep(Duration::from_millis(150));
            }
        }
    }
    let stopped = cancel.load(Ordering::Relaxed);
    let mut scenarios = Vec::new();
    if error.is_none() || !stopped {
        match fs::read_to_string(&result_file).map_err(|_| ()).and_then(|t| parse_behave_json(&t).map_err(|_| ())) {
            // Run for one scenario, behave reports every other one as skipped: those are not results.
            Ok(list) => scenarios = if item.line.is_some() { list.into_iter().filter(|s| s.status != "skipped").collect() } else { list },
            Err(()) if error.is_none() => {
                let last: Vec<String> = tail(&log_file, 4000).lines().rev().filter(|l| !l.trim().is_empty()).take(12).map(String::from).collect();
                error = Some(format!("behave gave no results. Its last output:\n{}", last.into_iter().rev().collect::<Vec<_>>().join("\n")));
            }
            Err(()) => {}
        }
    }
    if stopped {
        let _ = fs::remove_dir_all(work);
        return ("stopped".into(), None);
    }
    let technical = technical_reason(&scenarios, error.as_deref(), &tail(&log_file, 200_000));

    // What it depended on: what coverage saw run, and what the steps say.
    let mut files: BTreeSet<String> = BTreeSet::new();
    let mut mapping = "steps";
    if req.coverage && cov_data.is_file() {
        if let Some(ran) = coverage_report(req, &cov_data, &rc, &work.join("coverage.json")) {
            // What loading the steps executes, once per steps folder and run.
            let base = base_dir(folder, &item.path);
            let known = loading.lock().ok().and_then(|l| l.get(&base).cloned());
            let baseline = known.unwrap_or_else(|| {
                let found = dry_run_lines(req, item, &work.join("loading")).unwrap_or_default();
                if let Ok(mut l) = loading.lock() {
                    l.insert(base.clone(), found.clone());
                }
                found
            });
            let used = beyond_loading(&ran, &baseline);
            // And what those files import: a constant at module level they use runs only at import.
            files.extend(import_closure(folder, &base, &used));
            mapping = "coverage";
        }
    }
    let text = fs::read_to_string(folder.join(&item.path)).unwrap_or_default();
    let parsed = gherkin::parse(&text);
    let shared = shared_files(folder, &req.settings.shared);
    let (needed, _) = static_footprint(folder, &item.path, &parsed, &mut HashMap::new(), &shared);
    files.extend(needed);
    let hashed: BTreeMap<String, String> = files
        .into_iter()
        .map(|p| {
            let full = folder.join(&p);
            let changed = fs::metadata(&full).and_then(|m| m.modified()).map(|m| m > start_time).unwrap_or(false);
            let h = if changed { CHANGED_DURING_RUN.to_string() } else { hash_file(hashes, &full) };
            (p, h)
        })
        .collect();
    let print = fingerprint(&hashed);
    let ran_at = now_ms();

    // The log is kept beside the results.
    let log_name = format!("{}-{ran_at}.log", safe_name(&item.path));
    let logs = store.lock().map(|s| s.dir().join("logs")).unwrap_or_default();
    let _ = fs::create_dir_all(&logs);
    let kept_log = fs::rename(&log_file, logs.join(&log_name)).or_else(|_| fs::copy(&log_file, logs.join(&log_name)).map(|_| ())).is_ok();
    let _ = fs::remove_dir_all(work);

    let mut record = Record {
        fingerprint: print.clone(),
        files: hashed,
        mapping: mapping.into(),
        ran_at,
        duration_ms: started.elapsed().as_millis() as u64,
        branch: req.chat.branch.clone(),
        commit: req.chat.commit.clone(),
        chat: req.chat.name.clone(),
        main: req.chat.is_main,
        status: String::new(),
        scenarios,
        partial: item.line.is_some(),
        error: error.clone(),
        log: kept_log.then_some(log_name),
        technical: technical.clone(),
    };
    let Ok(mut store) = store.lock() else { return ("error".into(), technical) };
    if item.line.is_some() {
        // One scenario: merged into the whole result of the same code when there is one.
        if let Some(mut whole) = store.records(&item.path).iter().find(|r| r.fingerprint == print && !r.partial).cloned() {
            for fresh in &record.scenarios {
                match whole.scenarios.iter_mut().find(|s| s.line == fresh.line) {
                    Some(old) => *old = fresh.clone(),
                    None => whole.scenarios.push(fresh.clone()),
                }
            }
            whole.ran_at = ran_at;
            whole.error = record.error.clone().or(whole.error);
            whole.log = record.log.clone().or(whole.log);
            whole.technical = technical.clone();
            record = whole;
        }
    }
    record.status = if record.error.is_some() && record.scenarios.is_empty() { "error".into() } else { feature_status(&record.scenarios) };
    let status = record.status.clone();
    store.add(&item.path, record);
    store.save();
    (status, technical)
}

/// `coverage json` for a data file, read as files and lines.
fn coverage_report(req: &RunRequest, data: &Path, rc: &Path, out: &Path) -> Option<BTreeMap<String, BTreeSet<u64>>> {
    let ok = python_command(&req.python, &req.chat.folder, &req.env)
        .args(["-m", "coverage", "json", "-q"])
        .arg(format!("--rcfile={}", rc.display()))
        .arg(format!("--data-file={}", data.display()))
        .arg("-o")
        .arg(out)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    ok.then(|| coverage_lines(&fs::read_to_string(out).unwrap_or_default(), &req.chat.folder))
}

/// What loading a steps folder executes: behave's dry run (no step runs) under coverage.
fn dry_run_lines(req: &RunRequest, item: &RunItem, work: &Path) -> Option<BTreeMap<String, BTreeSet<u64>>> {
    let _ = fs::create_dir_all(work);
    let (rc, data) = (work.join("coveragerc"), work.join("coverage.data"));
    let _ = fs::write(&rc, "[run]\nbranch = False\n");
    let folder = &req.chat.folder;
    let mut command = python_command(&req.python, folder, &req.env);
    if req.fast_coverage {
        command.env("COVERAGE_CORE", "sysmon");
    }
    let ok = command
        .args(["-m", "coverage", "run"])
        .arg(format!("--rcfile={}", rc.display()))
        .arg(format!("--data-file={}", data.display()))
        .arg(format!("--source={}", folder.display()))
        .args(["-m", "behave", "--dry-run", "-f", "null", "--no-color"])
        .arg(&item.path)
        .args(split_args(&req.settings.args))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok();
    if !ok || !data.is_file() {
        return None;
    }
    coverage_report(req, &data, &rc, &work.join("coverage.json"))
}

/// The order a bulk run takes: the longest features first (by how long each took last time; a feature never timed
/// first of all, as it may be the longest), so that with several at once the run does not end waiting on one long
/// feature started last. Features tagged `@serial` come after the rest and run alone.
pub fn schedule(items: Vec<RunItem>, last_ms: &dyn Fn(&str) -> Option<u64>, serial: &dyn Fn(&str) -> bool) -> Vec<(RunItem, bool)> {
    let mut keyed: Vec<(bool, u64, usize, RunItem)> = items
        .into_iter()
        .enumerate()
        .map(|(i, item)| {
            let alone = serial(&item.path);
            (alone, last_ms(&item.path).unwrap_or(u64::MAX), i, item)
        })
        .collect();
    keyed.sort_by(|a, b| a.0.cmp(&b.0).then(b.1.cmp(&a.1)).then(a.2.cmp(&b.2)));
    keyed.into_iter().map(|(alone, _, _, item)| (item, alone)).collect()
}

/// Whether a feature file is tagged `@serial` (it shares something - a database, a port - with the others).
pub fn is_serial(folder: &Path, path: &str) -> bool {
    let parsed = gherkin::parse(&fs::read_to_string(folder.join(path)).unwrap_or_default());
    parsed.tags.iter().any(|t| t.eq_ignore_ascii_case("@serial"))
}

/// Who may start next: how many are running, and whether a `@serial` feature holds the run to itself.
#[derive(Default)]
struct Gate {
    running: usize,
    alone: bool,
}

/// Runs the items, `settings.parallel` at a time (longest first, `@serial` features alone), each recorded as it finishes.
pub fn run(req: RunRequest, store: Arc<Mutex<Store>>, hashes: Arc<Mutex<Hashes>>, cancel: Arc<AtomicBool>, progress: Arc<dyn Progress>) -> Outcome {
    let work_root = store.lock().map(|s| s.dir().join("work").join(format!("{}-{}", safe_name(&req.chat.key), now_ms()))).unwrap_or_default();
    let ordered = {
        let last = |path: &str| store.lock().ok().and_then(|s| s.records(path).iter().find(|r| !r.partial).map(|r| r.duration_ms));
        let serial = |path: &str| is_serial(&req.chat.folder, path);
        schedule(req.items.clone(), &last, &serial)
    };
    let queue = Arc::new(Mutex::new(ordered.into_iter().enumerate().collect::<VecDeque<_>>()));
    let gate = Arc::new((Mutex::new(Gate::default()), Condvar::new()));
    let results = Arc::new(Mutex::new(Vec::<(String, String, Option<String>)>::new()));
    let loading = Arc::new(Mutex::new(HashMap::new()));
    let req = Arc::new(req);
    let workers = (req.settings.parallel as usize).clamp(1, req.items.len().max(1));
    let handles: Vec<_> = (0..workers)
        .map(|_| {
            let (queue, gate, results, req, store, hashes, cancel, progress, work_root, loading) =
                (queue.clone(), gate.clone(), results.clone(), req.clone(), store.clone(), hashes.clone(), cancel.clone(), progress.clone(), work_root.clone(), loading.clone());
            std::thread::spawn(move || loop {
                if cancel.load(Ordering::Relaxed) {
                    break;
                }
                // Take the next feature when it may start: never beside a serial one, and a serial one only when nothing runs.
                let next = {
                    let (lock, ready) = &*gate;
                    let Ok(mut g) = lock.lock() else { break };
                    loop {
                        if cancel.load(Ordering::Relaxed) {
                            break None;
                        }
                        let Ok(mut q) = queue.lock() else { break None };
                        let Some((_, (_, alone))) = q.front() else { break None };
                        let alone = *alone;
                        if !g.alone && (!alone || g.running == 0) {
                            let taken = q.pop_front();
                            g.running += 1;
                            g.alone = alone;
                            break taken;
                        }
                        drop(q);
                        g = match ready.wait_timeout(g, Duration::from_millis(500)) {
                            Ok((g, _)) => g,
                            Err(_) => return,
                        };
                    }
                };
                let Some((i, (item, _))) = next else { break };
                progress.started(&item.path);
                let (status, technical) = run_one(&req, &item, &work_root.join(i.to_string()), &store, &hashes, &cancel, &loading);
                {
                    let (lock, ready) = &*gate;
                    if let Ok(mut g) = lock.lock() {
                        g.running = g.running.saturating_sub(1);
                        if g.running == 0 {
                            g.alone = false;
                        }
                    }
                    ready.notify_all();
                }
                progress.finished(&item.path, &status);
                if let Ok(mut r) = results.lock() {
                    r.push((item.path.clone(), status, technical));
                }
            })
        })
        .collect();
    for h in handles {
        let _ = h.join();
    }
    let _ = fs::remove_dir_all(&work_root);
    let results = results.lock().map(|r| r.clone()).unwrap_or_default();
    let failed = |s: &str| s == "failed" || s == "error";
    Outcome {
        technical: results.iter().filter_map(|(p, _, t)| t.clone().map(|t| (p.clone(), t))).collect(),
        passed: results.iter().filter(|(_, s, _)| s == "passed").count(),
        failed: results.iter().filter(|(_, s, _)| failed(s)).count(),
        other: results.iter().filter(|(_, s, _)| !matches!(s.as_str(), "passed" | "failed" | "error")).count(),
        stopped: cancel.load(Ordering::Relaxed),
        failed_names: results.iter().filter(|(_, s, _)| failed(s)).map(|(p, _, _)| p.clone()).collect(),
    }
}

// ─── A bulk run that did not finish ──────────────────────────────────────────

/// The features a run was asked for, kept until it ends: when Fire Code closes in the middle (or the machine does),
/// the window offers to run just the ones that have no result since it started (asked for).
pub fn save_plan(store_dir: &Path, chat: &str, items: &[RunItem], started: u64) {
    let _ = fs::create_dir_all(store_dir);
    let plan = json!({ "chat": chat, "startedAt": started, "items": items });
    let _ = fs::write(store_dir.join(format!("plan-{}.json", safe_name(chat))), plan.to_string());
}

pub fn clear_plan(store_dir: &Path, chat: &str) {
    let _ = fs::remove_file(store_dir.join(format!("plan-{}.json", safe_name(chat))));
}

/// The chat's unfinished run, if it left features without a result: those features, and when it started.
pub fn unfinished(store: &Store, chat: &str) -> Option<(Vec<RunItem>, u64, usize)> {
    let text = fs::read_to_string(store.dir().join(format!("plan-{}.json", safe_name(chat)))).ok()?;
    let plan: Value = serde_json::from_str(&text).ok()?;
    let started = plan["startedAt"].as_u64()?;
    let items: Vec<RunItem> = serde_json::from_value(plan["items"].clone()).ok()?;
    let total = items.len();
    let left: Vec<RunItem> = items.into_iter().filter(|i| !store.records(&i.path).iter().any(|r| r.ran_at >= started)).collect();
    (!left.is_empty()).then_some((left, started, total))
}

// ─── Asking the chat's agent to fix the tests ───────────────────────────────

/// Uncommitted and new files in a folder, each with its content hash: what the agent changes shows as a difference.
pub fn dirty_files(folder: &Path) -> BTreeMap<String, String> {
    let mut paths: BTreeSet<String> = BTreeSet::new();
    paths.extend(git_lines(folder, &["diff", "--name-only", "-z", "HEAD"]).unwrap_or_default());
    paths.extend(git_lines(folder, &["ls-files", "-z", "--others", "--exclude-standard"]).unwrap_or_default());
    paths
        .into_iter()
        .map(|p| {
            let hash = fs::read(folder.join(&p)).map(|b| content_hash(&b)).unwrap_or_else(|_| MISSING.into());
            (p, hash)
        })
        .collect()
}

/// Files that differ between two `dirty_files` readings.
pub fn changed_between(before: &BTreeMap<String, String>, after: &BTreeMap<String, String>) -> Vec<String> {
    let mut out: BTreeSet<String> = BTreeSet::new();
    for (p, h) in after {
        if before.get(p) != Some(h) {
            out.insert(p.clone());
        }
    }
    for p in before.keys() {
        if !after.contains_key(p) {
            out.insert(p.clone());
        }
    }
    out.into_iter().collect()
}

/// Whether a changed file is part of the tests: under a features folder (steps, environment.py, data beside them),
/// behave's configuration or the test requirements at the top, a conftest, or a folder named features/tests/test.
pub fn is_test_file(folder: &Path, path: &str, features: &[String]) -> bool {
    let path = path.replace('\\', "/");
    let name = path.rsplit('/').next().unwrap_or(&path);
    if (!path.contains('/') && CONFIG_FILES.contains(&name)) || name == "conftest.py" {
        return true;
    }
    if path.split('/').any(|part| matches!(part, "features" | "tests" | "test")) {
        return true;
    }
    let steps = steps_dir_name(folder);
    features.iter().any(|f| {
        let base = base_dir(folder, f);
        rel(folder, &base).is_some_and(|b| {
            // A features folder at the top of the codebase: only its steps and environment.py, not the whole codebase.
            let inside = if b.is_empty() { String::new() } else { format!("{b}/") };
            (!b.is_empty() && path.starts_with(&inside)) || path == format!("{inside}environment.py") || path.starts_with(&format!("{inside}{steps}/"))
        })
    })
}

/// The last lines of a run's output, for the agent: where behave said what went wrong.
pub fn log_tail(store_dir: &Path, name: &str, lines: usize) -> String {
    let text = read_log(store_dir, name).unwrap_or_default();
    let kept: Vec<&str> = text.lines().rev().filter(|l| !l.trim().is_empty()).take(lines).collect();
    let joined = kept.into_iter().rev().collect::<Vec<_>>().join("\n");
    let chars: Vec<char> = joined.chars().collect();
    if chars.len() > 3000 {
        chars[chars.len() - 3000..].iter().collect()
    } else {
        joined
    }
}

/// What the chat's agent is asked: fix the tests so they run, never the application's code.
pub fn fix_request(features: &[(String, String, String)], attempt: u32, max: u32, python: &Path) -> String {
    let mut lines = vec![
        format!("These acceptance-test features could not run for a technical reason - not because the behaviour they test is wrong (attempt {attempt} of {max}). Please fix the tests so that they run."),
        String::new(),
        "Fix only the test side: step definitions, environment.py and its hooks, fixtures and test data, the behave configuration, \
         test dependencies. Do NOT change the application's code to make a test pass, and do not change what a scenario checks. \
         If the only fix is in the application's code, or the cause is outside this folder (a service that is not running, a \
         missing credential or setting), change nothing and say exactly what is needed."
            .to_string(),
        String::new(),
    ];
    for (i, (path, reason, tail)) in features.iter().enumerate() {
        if i >= 15 {
            lines.push(format!("- and {} more: {}", features.len() - 15, features[15..].iter().map(|(p, _, _)| p.as_str()).collect::<Vec<_>>().join(", ")));
            break;
        }
        lines.push(format!("- {path}: {reason}"));
        if !tail.trim().is_empty() {
            lines.push(format!("  Last output:\n```\n{tail}\n```"));
        }
    }
    lines.push(String::new());
    lines.push(format!(
        "You may run one feature to check a fix: {} -m behave <feature file>. Do not run them all - Fire Code runs these \
         features again by itself when you finish. Then call attempt_completion saying what you changed and why, or what \
         is needed that you could not do.",
        python.display()
    ));
    lines.join("\n")
}

pub fn read_log(store_dir: &Path, name: &str) -> Option<String> {
    if name.contains(['/', '\\']) || name.contains("..") {
        return None;
    }
    let path = store_dir.join("logs").join(name);
    path.is_file().then(|| tail(&path, 400_000))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("fc-acc-{name}-{}", now_ms()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_branch_folder_finds_its_python_in_the_main_checkout_or_light_codes_setting() {
        let root = temp("python");
        let (main, branch) = (root.join("repo"), root.join("repo.worktrees").join("feature-x"));
        let main_venv = main.join(".venv").join("Scripts");
        fs::create_dir_all(&main_venv).unwrap();
        fs::create_dir_all(&branch).unwrap();
        fs::write(main_venv.join("python.exe"), "").unwrap();
        let chat = ChatInfo { key: "p~2".into(), codebase: "p".into(), name: "x".into(), folder: branch.clone(), main_folder: main.clone(), branch: "feature/x".into(), default_branch: "main".into(), is_main: false, commit: String::new() };
        let auto = Settings::default();
        // Nothing in the branch folder: master's .venv.
        assert_eq!(python_for(&auto, &chat, None), main_venv.join("python.exe"));

        // Light Code's python.venvPath - this codebase's own over the general one, relative to the codebase.
        let shared = root.join("envs").join("qa").join("Scripts");
        fs::create_dir_all(&shared).unwrap();
        fs::write(shared.join("python.exe"), "").unwrap();
        let own = main.join("tools-env").join("Scripts");
        fs::create_dir_all(&own).unwrap();
        fs::write(own.join("python.exe"), "").unwrap();
        let config = root.join("config.json");
        let key = main.to_string_lossy().to_uppercase();
        fs::write(&config, json!({ "python": { "venvPath": root.join("envs").join("qa") }, "workspaces": { key: { "python": { "venvPath": "tools-env" } } } }).to_string()).unwrap();
        let configured = configured_venv(&config, &main);
        assert_eq!(configured.as_deref(), Some(own.join("python.exe").as_path()));
        fs::write(&config, json!({ "python": { "venvPath": root.join("envs").join("qa") } }).to_string()).unwrap();
        let configured = configured_venv(&config, &main);
        assert_eq!(configured.as_deref(), Some(shared.join("python.exe").as_path()));
        assert_eq!(python_for(&auto, &chat, configured.as_deref()), shared.join("python.exe"), "the setting comes before master's .venv");

        // The branch's own .venv wins over both; a chosen Python over everything.
        let branch_venv = branch.join(".venv").join("Scripts");
        fs::create_dir_all(&branch_venv).unwrap();
        fs::write(branch_venv.join("python.exe"), "").unwrap();
        assert_eq!(python_for(&auto, &chat, configured.as_deref()), branch_venv.join("python.exe"));
        let chosen = Settings { python: "C:\\envs\\x\\python.exe".into(), ..Settings::default() };
        assert_eq!(python_for(&chosen, &chat, configured.as_deref()), PathBuf::from("C:\\envs\\x\\python.exe"));

        // Every one of them is offered, each once, with where it came from.
        let found = python_candidates(&chat, configured.as_deref());
        let sources: Vec<&str> = found.iter().map(|(_, s)| s.as_str()).collect();
        assert!(sources.contains(&"This branch folder's .venv") && sources.contains(&"The main checkout's .venv"), "{sources:?}");
        assert!(sources.contains(&"Light Code's Python setting (python.venvPath)") && sources.last() == Some(&"python on PATH"), "{sources:?}");
        let _ = fs::remove_dir_all(&root);
    }

    const BEHAVE_JSON: &str = r#"[{"keyword":"Feature","name":"Refunds","location":"features/refund.feature:1","status":"failed","elements":[
      {"type":"background","keyword":"Background","name":"","location":"features/refund.feature:3","steps":[{"keyword":"Given","name":"a till","location":"features/refund.feature:4","result":{"status":"passed","duration":0.001}}]},
      {"type":"scenario","keyword":"Scenario","name":"Full refund","location":"features/refund.feature:6","status":"passed","steps":[{"keyword":"When","name":"I refund","location":"features/refund.feature:7","result":{"status":"passed","duration":0.01}}]},
      {"type":"scenario","keyword":"Scenario Outline","name":"Partial -- @1.1","location":"features/refund.feature:15","status":"failed","steps":[
        {"keyword":"When","name":"I refund 4","location":"features/refund.feature:10","result":{"status":"failed","duration":0.2,"error_message":["Assertion Failed: 6 != 7","  File x"]}},
        {"keyword":"Then","name":"left 6","location":"features/refund.feature:11","result":{"status":"skipped","duration":0}}]}]}]"#;

    #[test]
    fn reads_behave_results_with_backgrounds_errors_and_rows() {
        let list = parse_behave_json(BEHAVE_JSON).unwrap();
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].steps.len(), 2, "the background step joins the scenario");
        assert!(list[0].steps[0].background);
        // behave 1.3: background steps listed inside the scenario too, and still marked as background.
        let inside = BEHAVE_JSON.replace(r#""steps":[{"keyword":"When","name":"I refund","location":"features/refund.feature:7""#, r#""steps":[{"keyword":"Given","name":"a till","location":"features/refund.feature:4","result":{"status":"passed","duration":0.001}},{"keyword":"When","name":"I refund","location":"features/refund.feature:7""#);
        let again = parse_behave_json(&inside).unwrap();
        assert_eq!(again[0].steps.len(), 2);
        assert!(again[0].steps[0].background && !again[0].steps[1].background);
        assert_eq!(list[1].line, 15);
        assert_eq!(list[1].status, "failed");
        assert_eq!(list[1].error.as_deref(), Some("Assertion Failed: 6 != 7\n  File x"));
        assert_eq!(list[1].duration_ms, 201);
        assert_eq!(feature_status(&list), "failed");
        assert!(parse_behave_json("not json").is_err());
    }

    #[test]
    fn step_patterns_in_both_matchers() {
        let src = r#"
from behave import given, when, then, use_step_matcher

@given('a sale of {amount:f}')
def sale(context, amount): pass

@when(u"I refund {what}")
def refund(context, what): pass

use_step_matcher("re")

@then(r'the balance is (?P<n>\d+)')
def balance(context, n): pass

@step(
    'anything goes'
)
def any_(context): pass
"#;
        let (defs, unreadable) = read_step_file(src, "features/steps/money.py");
        assert!(!unreadable);
        assert_eq!(defs.len(), 4);
        assert!(defs[0].pattern.as_ref().unwrap().is_match("a sale of 10.50"));
        assert!(!defs[0].pattern.as_ref().unwrap().is_match("a sale of ten"));
        assert!(defs[1].pattern.as_ref().unwrap().is_match("I refund it all"));
        assert!(defs[2].pattern.as_ref().unwrap().is_match("the balance is 0"));
        assert!(!defs[2].pattern.as_ref().unwrap().is_match("the balance is 0 now"));
        assert_eq!(defs[3].kind, "step");
        assert_eq!(python_string(r#"r"a\d" rest"#).as_deref(), Some(r"a\d"));
        assert_eq!(python_string(r#"'it\'s'"#).as_deref(), Some("it's"));
        assert_eq!(parse_pattern("a {{literal}} {x:d}"), r"^a \{literal\} ([-+]?\d+)$");
    }

    #[test]
    fn a_feature_depends_on_its_steps_and_what_they_import() {
        let dir = temp("deps");
        fs::create_dir_all(dir.join("features/steps")).unwrap();
        fs::create_dir_all(dir.join("app/pricing")).unwrap();
        fs::write(dir.join("features/refund.feature"), "Feature: R\n  Scenario: S\n    Given a sale of 10\n    Then nothing matches me\n").unwrap();
        fs::write(dir.join("features/steps/money.py"), "from app.pricing import fees\n@given('a sale of {n:d}')\ndef s(c, n): pass\n").unwrap();
        fs::write(dir.join("features/steps/other.py"), "@given('unrelated')\ndef u(c): pass\n").unwrap();
        fs::write(dir.join("features/environment.py"), "").unwrap();
        fs::write(dir.join("app/__init__.py"), "").unwrap();
        fs::write(dir.join("app/pricing/__init__.py"), "").unwrap();
        fs::write(dir.join("app/pricing/fees.py"), "from .rates import RATE\n").unwrap();
        fs::write(dir.join("app/pricing/rates.py"), "RATE = 1\n").unwrap();
        fs::write(dir.join("behave.ini"), "[behave]\n").unwrap();
        let text = fs::read_to_string(dir.join("features/refund.feature")).unwrap();
        let (files, undefined) = static_footprint(&dir, "features/refund.feature", &gherkin::parse(&text), &mut HashMap::new(), &[]);
        let files: Vec<&str> = files.iter().map(String::as_str).collect();
        for want in ["features/refund.feature", "features/steps/money.py", "features/environment.py", "app/pricing/fees.py", "app/pricing/rates.py", "behave.ini"] {
            assert!(files.contains(&want), "{want} missing from {files:?}");
        }
        assert!(!files.contains(&"features/steps/other.py"));
        assert_eq!(undefined, vec![(4, "nothing matches me".to_string())]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn steps_defined_in_an_imported_module_and_a_renamed_steps_folder_are_found() {
        let dir = temp("deps-lib");
        fs::create_dir_all(dir.join("tests/acceptance/step_defs")).unwrap();
        fs::create_dir_all(dir.join("tests/steplib")).unwrap();
        fs::create_dir_all(dir.join("app")).unwrap();
        fs::write(dir.join("pyproject.toml"), "[tool.behave]\nsteps_dir = \"step_defs\"  # renamed\n").unwrap();
        fs::write(dir.join("tests/acceptance/orders.feature"), "Feature: O\n  Scenario: S\n    Given an order of 3 items\n").unwrap();
        fs::write(dir.join("tests/acceptance/step_defs/all.py"), "from tests.steplib.orders import *\n").unwrap();
        fs::write(dir.join("tests/__init__.py"), "").unwrap();
        fs::write(dir.join("tests/steplib/__init__.py"), "").unwrap();
        fs::write(dir.join("tests/steplib/orders.py"), "from app.orders import place\n@given('an order of {n:d} items')\ndef o(c, n): pass\n").unwrap();
        fs::write(dir.join("app/__init__.py"), "").unwrap();
        fs::write(dir.join("app/orders.py"), "def place(): pass\n").unwrap();
        assert_eq!(steps_dir_name(&dir), "step_defs");
        let text = fs::read_to_string(dir.join("tests/acceptance/orders.feature")).unwrap();
        let (files, undefined) = static_footprint(&dir, "tests/acceptance/orders.feature", &gherkin::parse(&text), &mut HashMap::new(), &[]);
        let files: Vec<&str> = files.iter().map(String::as_str).collect();
        for want in ["tests/steplib/orders.py", "app/orders.py", "pyproject.toml"] {
            assert!(files.contains(&want), "{want} missing from {files:?}");
        }
        assert!(undefined.is_empty(), "{undefined:?}");
        let _ = fs::remove_dir_all(&dir);
    }

    fn record(branch: &str, main: bool, files: &[(&str, &str)], ran_at: u64) -> Record {
        let files: BTreeMap<String, String> = files.iter().map(|(p, h)| (p.to_string(), h.to_string())).collect();
        Record {
            fingerprint: fingerprint(&files),
            files,
            mapping: "coverage".into(),
            ran_at,
            duration_ms: 1,
            branch: branch.into(),
            commit: "abc".into(),
            chat: "c".into(),
            main,
            status: "passed".into(),
            scenarios: Vec::new(),
            partial: false,
            error: None,
            log: None,
            technical: None,
        }
    }

    fn step(status: &str, error: Option<&str>) -> StepResult {
        StepResult { line: 3, keyword: "Given".into(), name: "a user".into(), status: status.into(), duration_ms: 1, error: error.map(String::from), background: false }
    }
    fn scenario(steps: Vec<StepResult>) -> ScenarioResult {
        ScenarioResult { line: 2, name: "s".into(), status: "failed".into(), duration_ms: 1, steps, error: None }
    }

    #[test]
    fn a_failed_assertion_is_never_technical_and_a_broken_test_is() {
        let assertion = [scenario(vec![step("failed", Some("Traceback ...\nAssertionError: expected 3, got 2"))])];
        assert_eq!(technical_reason(&assertion, None, ""), None);
        let import = [scenario(vec![step("failed", Some("Traceback ...\nModuleNotFoundError: No module named 'helpers'"))])];
        assert!(technical_reason(&import, None, "").unwrap().contains("No module named 'helpers'"));
        let undefined = [scenario(vec![step("undefined", None)])];
        assert!(technical_reason(&undefined, None, "").unwrap().contains("no definition"));
        let hook = [scenario(vec![step("skipped", None)])];
        assert!(technical_reason(&hook, None, "HOOK-ERROR in before_all: KeyError: 'DB_URL'").unwrap().contains("environment.py"));
        assert!(technical_reason(&[], Some("behave gave no results. Its last output:\nConfigError: No steps directory"), "").unwrap().contains("ConfigError"));
        // A timeout or a stop could be the application: not given to the agent.
        assert_eq!(technical_reason(&[], Some("Stopped after 30 minutes (the limit in the settings)."), ""), None);
        // behave 1.3: the exception is only in the text output.
        let errored = [scenario(vec![step("failed", None)])];
        assert!(technical_reason(&errored, None, "    import helpers\nModuleNotFoundError: No module named 'helpers'\n").unwrap().contains("No module named 'helpers'"));
        assert_eq!(technical_reason(&errored, None, "AssertionError: 6 != 5\n"), None);
    }

    #[test]
    fn a_run_that_did_not_finish_leaves_the_features_with_no_result_from_it() {
        let dir = temp("acc-plan");
        let mut store = Store::load(&dir);
        let item = |p: &str| RunItem { path: p.into(), line: None };
        save_plan(&dir, "p~2", &[item("a.feature"), item("b.feature"), item("c.feature")], 1000);
        store.add("a.feature", record("main", true, &[("a.feature", "1")], 2000));
        store.add("b.feature", record("main", true, &[("b.feature", "1")], 500));
        let (left, started, total) = unfinished(&store, "p~2").unwrap();
        assert_eq!((started, total), (1000, 3));
        assert_eq!(left.iter().map(|i| i.path.as_str()).collect::<Vec<_>>(), vec!["b.feature", "c.feature"]);
        clear_plan(&dir, "p~2");
        assert!(unfinished(&store, "p~2").is_none());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn what_the_agent_changed_is_sorted_into_tests_and_everything_else() {
        let dir = temp("acc-testfiles");
        fs::create_dir_all(dir.join("features/steps")).unwrap();
        fs::write(dir.join("features/a.feature"), "Feature: A\n").unwrap();
        let features = vec!["features/a.feature".to_string()];
        for test in ["features/steps/a_steps.py", "features/environment.py", "behave.ini", "requirements-dev.txt", "tests/helpers.py", "conftest.py"] {
            assert!(is_test_file(&dir, test, &features), "{test}");
        }
        for app in ["app/fees.py", "src/payments/refund.py", "setup.py"] {
            assert!(!is_test_file(&dir, app, &features), "{app}");
        }
        let before: BTreeMap<String, String> = [("features/steps/a_steps.py".to_string(), "1".to_string()), ("app/x.py".to_string(), "1".to_string())].into();
        let after: BTreeMap<String, String> = [("features/steps/a_steps.py".to_string(), "2".to_string()), ("app/y.py".to_string(), "1".to_string())].into();
        assert_eq!(changed_between(&before, &after), vec!["app/x.py", "app/y.py", "features/steps/a_steps.py"]);
        let text = fix_request(&[("features/a.feature".into(), "A step has no definition".into(), "Traceback...".into())], 1, 2, Path::new("python"));
        assert!(text.contains("Do NOT change the application's code"));
        assert!(text.contains("features/a.feature: A step has no definition"));
        assert!(text.contains("attempt 1 of 2"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_bulk_run_starts_the_longest_first_and_keeps_serial_features_for_last() {
        let item = |p: &str| RunItem { path: p.into(), line: None };
        let last = |p: &str| match p {
            "short.feature" => Some(5),
            "long.feature" => Some(500),
            "medium.feature" => Some(50),
            _ => None,
        };
        let serial = |p: &str| p == "db.feature";
        let order: Vec<(String, bool)> =
            schedule(vec![item("short.feature"), item("db.feature"), item("medium.feature"), item("new.feature"), item("long.feature")], &last, &serial).into_iter().map(|(i, a)| (i.path, a)).collect();
        assert_eq!(
            order,
            vec![("new.feature".into(), false), ("long.feature".into(), false), ("medium.feature".into(), false), ("short.feature".into(), false), ("db.feature".into(), true)]
        );
    }

    #[test]
    fn a_branch_reuses_main_until_it_changes_what_the_feature_runs() {
        let main = record("main", true, &[("f.feature", "1"), ("app/a.py", "1"), ("app/b.py", "1")], 10);
        let records = vec![main];
        let required: BTreeSet<String> = ["f.feature".to_string()].into();
        // Same code on the branch: main's result holds.
        let mut same = |_: &str| "1".to_string();
        assert!(matches!(standing(&records, &required, "feature/x", &mut same), Standing::Current(r) if r.main));
        // A file the feature ran changed: stale, and it says which.
        let mut changed = |p: &str| if p == "app/b.py" { "2".to_string() } else { "1".to_string() };
        match standing(&records, &required, "feature/x", &mut changed) {
            Standing::Stale(_, changes) => assert_eq!(changes, vec![Change { path: "app/b.py".into(), why: "changed".into() }]),
            _ => panic!("should be stale"),
        }
        // A file the feature never ran changed: still main's result.
        let mut elsewhere = |p: &str| if p == "app/zzz.py" { "9".to_string() } else { "1".to_string() };
        assert!(matches!(standing(&records, &required, "feature/x", &mut elsewhere), Standing::Current(_)));
        // A step file it newly depends on: stale, "new".
        let more: BTreeSet<String> = ["f.feature".to_string(), "steps/new.py".to_string()].into();
        assert!(matches!(standing(&records, &more, "feature/x", &mut same), Standing::Stale(_, c) if c[0].why == "new"));
        // The branch ran it after its change: its own result holds there, main's still holds on main.
        let branch_run = record("feature/x", false, &[("f.feature", "1"), ("app/a.py", "1"), ("app/b.py", "2")], 20);
        let records = vec![branch_run, records[0].clone()];
        assert!(matches!(standing(&records, &required, "feature/x", &mut changed), Standing::Current(r) if !r.main));
        assert!(matches!(standing(&records, &required, "main", &mut same), Standing::Current(r) if r.main));
        // Never run anywhere.
        assert!(matches!(standing(&[], &required, "main", &mut same), Standing::NeverRun));
    }

    #[test]
    fn a_file_changed_during_the_run_never_matches() {
        let r = record("main", true, &[("f.feature", CHANGED_DURING_RUN)], 1);
        let mut same = |_: &str| CHANGED_DURING_RUN.to_string();
        assert!(matches!(standing(&[r], &BTreeSet::new(), "main", &mut same), Standing::Stale(..)));
    }

    #[test]
    fn coverage_lists_only_the_codebases_own_files() {
        let dir = temp("cov");
        let json = format!(
            r#"{{"files":{{"app/a.py":{{"summary":{{"covered_lines":3}}}},"{}":{{"summary":{{"covered_lines":2}}}},".venv/Lib/site-packages/x.py":{{"summary":{{"covered_lines":9}}}},"app/unused.py":{{"summary":{{"covered_lines":0}}}}}}}}"#,
            dir.join("features").join("steps").join("s.py").to_string_lossy().replace('\\', "\\\\")
        );
        assert_eq!(coverage_files(&json, &dir), vec!["app/a.py".to_string(), "features/steps/s.py".to_string()]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn only_code_run_beyond_loading_the_steps_counts() {
        let map = |items: &[(&str, &[u64])]| items.iter().map(|(f, l)| (f.to_string(), l.iter().copied().collect::<BTreeSet<u64>>())).collect::<BTreeMap<_, _>>();
        let loading = map(&[("shop/money.py", &[1]), ("shop/login.py", &[1, 4]), ("steps/a.py", &[1, 2])]);
        let ran = map(&[("shop/money.py", &[1]), ("shop/login.py", &[1, 4, 6, 7]), ("shop/audit.py", &[1, 5]), ("steps/a.py", &[1, 2])]);
        let used: Vec<String> = beyond_loading(&ran, &loading).into_iter().collect();
        assert_eq!(used, vec!["shop/audit.py".to_string(), "shop/login.py".to_string()]);
    }

    #[test]
    fn line_endings_do_not_change_a_hash_and_the_store_keeps_main() {
        assert_eq!(content_hash(b"a\r\nb\r\n"), content_hash(b"a\nb\n"));
        assert_ne!(content_hash(b"a\nb\n"), content_hash(b"a\nc\n"));
        let dir = temp("store");
        let mut store = Store::load(&dir);
        store.add("f", record("main", true, &[("f", "0")], 1));
        for i in 0..30 {
            store.add("f", record("b", false, &[("f", &i.to_string())], 100 + i));
        }
        assert_eq!(store.records("f").len(), KEEP_PER_FEATURE + 1);
        assert!(store.records("f").iter().any(|r| r.main));
        store.save();
        assert_eq!(Store::load(&dir).records("f").len(), KEEP_PER_FEATURE + 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_question_for_the_agent_names_every_feature_and_what_is_already_decided() {
        let dir = temp("ask");
        let text = impact_question(&dir, &dir, &[("features/a.feature".into(), "A".into(), "stale".into()), ("features/b.feature".into(), "B".into(), "passed".into())]);
        assert!(text.contains("features/a.feature (A) - already marked to re-run"));
        assert!(text.contains("features/b.feature (B) - passing, and nothing it ran has changed"));
        assert!(text.contains("SQL, templates"));
        assert!(text.contains("Do not run them"));
        let _ = fs::remove_dir_all(&dir);
    }

    /// Real behave and coverage, on a real git repository with a branch folder. Run with
    /// `LC_ACC_PYTHON=<python with behave and coverage> LC_ACC_REPO=<repo> cargo test real_behave -- --ignored`.
    #[test]
    #[ignore]
    fn real_behave_end_to_end() {
        let python = PathBuf::from(std::env::var("LC_ACC_PYTHON").expect("LC_ACC_PYTHON"));
        let source = PathBuf::from(std::env::var("LC_ACC_REPO").expect("LC_ACC_REPO"));
        let root = temp("e2e");
        let repo = root.join("repo");
        let git = |dir: &Path, args: &[&str]| {
            let ok = Command::new("git").args(args).current_dir(dir).status().unwrap().success();
            assert!(ok, "git {args:?}");
        };
        git(&root, &["clone", "-q", &source.to_string_lossy(), "repo"]);
        let env = Env { vars: Vec::new(), path: None };
        let store = Arc::new(Mutex::new(Store::load(&root.join("acceptance"))));
        let hashes = Arc::new(Mutex::new(Hashes::default()));
        struct Quiet;
        impl Progress for Quiet {
            fn started(&self, _: &str) {}
            fn finished(&self, _: &str, _: &str) {}
        }
        let settings = Settings::default();
        let run_all = |chat: &ChatInfo, items: Vec<RunItem>| {
            run(
                RunRequest { fast_coverage: false, chat: chat.clone(), items, settings: settings.clone(), python: python.clone(), env: Env { vars: Vec::new(), path: None }, coverage: true },
                store.clone(),
                hashes.clone(),
                Arc::new(AtomicBool::new(false)),
                Arc::new(Quiet),
            )
        };
        let view_of = |chat: &ChatInfo| {
            let probe = probe(&python, &chat.folder, &env);
            compute_view(&ViewInput { chat, settings: &settings, store: &store, hashes: &hashes, probe: Some(&probe), python: &python })
        };
        let status = |view: &Value, path: &str| view["features"].as_array().unwrap().iter().find(|f| f["path"] == path).unwrap()["status"].as_str().unwrap().to_string();

        // Main runs every feature, recording what each ran.
        let main = read_chat("p", "p", "Chat 1", &repo, &repo);
        assert!(main.is_main, "{main:?}");
        let all = feature_files(&repo).into_iter().map(|path| RunItem { path, line: None }).collect();
        let outcome = run_all(&main, all);
        assert_eq!((outcome.passed, outcome.failed), (2, 0));
        let view = view_of(&main);
        assert_eq!(status(&view, "features/login.feature"), "passed");
        let login = view["features"].as_array().unwrap().iter().find(|f| f["path"] == "features/login.feature").unwrap().clone();
        let depends: Vec<&str> = login["depends"].as_array().unwrap().iter().map(|d| d["path"].as_str().unwrap()).collect();
        assert!(depends.contains(&"shop/audit.py"), "coverage saw the module reached only at run time: {depends:?}");
        assert_eq!(login["result"]["mapping"], "coverage");

        // A branch folder with the same code reuses main's results.
        git(&repo, &["worktree", "add", "-q", "-b", "feature/x", "../branch"]);
        let folder = root.join("branch");
        let branch = read_chat("p~2", "p", "Branch", &folder, &repo);
        assert!(!branch.is_main);
        let view = view_of(&branch);
        assert_eq!(status(&view, "features/login.feature"), "passed");
        assert_eq!(view["features"][0]["result"]["main"], true);

        // Shared code only login runs changes: only login needs a run; refunds keeps main's result.
        fs::write(folder.join("shop/audit.py"), "SEEN = []\n\n\ndef record(user):\n    SEEN.append(user.upper())\n").unwrap();
        // And a change that breaks refunds.
        fs::write(folder.join("shop/money.py"), "def fee(amount):\n    return 1\n").unwrap();
        let view = view_of(&branch);
        assert_eq!(status(&view, "features/login.feature"), "stale");
        assert_eq!(status(&view, "features/refunds.feature"), "stale");
        let changed: Vec<String> = view["features"].as_array().unwrap().iter().find(|f| f["path"] == "features/login.feature").unwrap()["changes"]
            .as_array().unwrap().iter().map(|c| c["path"].as_str().unwrap().to_string()).collect();
        assert_eq!(changed, vec!["shop/audit.py".to_string()], "money.py is not login's");

        // Run what changed: refunds now fails, at the step and with behave's message.
        let outcome = run_all(&branch, vec![RunItem { path: "features/login.feature".into(), line: None }, RunItem { path: "features/refunds.feature".into(), line: None }]);
        assert_eq!((outcome.passed, outcome.failed), (1, 1));
        let view = view_of(&branch);
        assert_eq!(status(&view, "features/refunds.feature"), "failed");
        let refunds = view["features"].as_array().unwrap().iter().find(|f| f["path"] == "features/refunds.feature").unwrap().clone();
        let full = &refunds["scenarios"][0];
        assert_eq!(full["status"], "failed");
        let failing_step = full["runs"][0]["steps"].as_array().unwrap().iter().find(|s| s["status"] == "failed").unwrap();
        assert_eq!(failing_step["line"], 9);
        assert!(failing_step["error"].as_str().unwrap().contains("-1 != 0"), "{failing_step}");
        assert!(full["runs"][0]["steps"][0]["background"].as_bool().unwrap());
        assert_eq!(refunds["scenarios"][1]["runs"].as_array().unwrap().len(), 2, "each example row has its result");

        if let Ok(dump) = std::env::var("LC_ACC_DUMP") {
            let _ = fs::write(dump, view.to_string());
        }
        // Main is untouched by the branch.
        assert_eq!(status(&view_of(&main), "features/refunds.feature"), "passed");

        // Fixed on the branch, one scenario re-run: merged into the feature's result, the others not overwritten.
        fs::write(folder.join("shop/money.py"), "def fee(amount):\n    return 0\n").unwrap();
        let outcome = run_all(&branch, vec![RunItem { path: "features/refunds.feature".into(), line: Some(7) }]);
        assert_eq!(outcome.failed, 0);
        let view = view_of(&branch);
        let refunds = view["features"].as_array().unwrap().iter().find(|f| f["path"] == "features/refunds.feature").unwrap().clone();
        assert_eq!(refunds["scenarios"][0]["status"], "passed");
        // Same code as main again, so main's whole result holds; the scenario run is recorded too.
        assert_eq!(status(&view, "features/refunds.feature"), "passed");
        let _ = Command::new("git").args(["worktree", "remove", "--force", "../branch"]).current_dir(&repo).status();
        let _ = fs::remove_dir_all(&root);
    }

    /// Real behave, several features at once: a broken test is told apart from a failing behaviour, `@serial` runs
    /// alone, and coverage still maps with Python 3.12's monitoring. `LC_ACC_PYTHON=<python with behave and coverage>
    /// cargo test real_behave_technical -- --ignored`.
    #[test]
    #[ignore]
    fn real_behave_technical_failures_and_parallel_runs() {
        let python = PathBuf::from(std::env::var("LC_ACC_PYTHON").expect("LC_ACC_PYTHON"));
        let root = temp("e2e-tech");
        let repo = root.join("repo");
        fs::create_dir_all(repo.join("features/steps")).unwrap();
        fs::create_dir_all(repo.join("shop")).unwrap();
        fs::write(repo.join("shop/__init__.py"), "").unwrap();
        fs::write(repo.join("shop/money.py"), "def add(a, b):\n    return a + b\n").unwrap();
        fs::write(
            repo.join("features/steps/steps.py"),
            "import time\nfrom behave import given, then\nfrom shop.money import add\n\n@given('the numbers {a:d} and {b:d}')\ndef step_numbers(context, a, b):\n    context.total = add(a, b)\n\n@then('the total is {n:d}')\ndef step_total(context, n):\n    assert context.total == n, f'{context.total} != {n}'\n\n@given('a helper library')\ndef step_helper(context):\n    import helpers_that_are_missing  # noqa\n\n@given('a slow start')\ndef step_slow(context):\n    time.sleep(1.5)\n",
        )
        .unwrap();
        let feature = |name: &str, tags: &str, steps: &str| fs::write(repo.join(format!("features/{name}.feature")), format!("{tags}Feature: {name}\n\n  Scenario: s\n{steps}")).unwrap();
        feature("adds", "", "    Given the numbers 2 and 3\n    Then the total is 5\n");
        feature("wrong", "", "    Given the numbers 2 and 3\n    Then the total is 6\n");
        feature("import", "", "    Given a helper library\n");
        feature("undefined", "", "    Given a step nobody wrote\n");
        feature("serial", "@serial\n", "    Given a slow start\n    Given the numbers 1 and 1\n    Then the total is 2\n");
        feature("slow", "", "    Given a slow start\n    Given the numbers 1 and 1\n    Then the total is 2\n");
        let git = |args: &[&str]| assert!(Command::new("git").args(args).current_dir(&repo).status().unwrap().success());
        git(&["init", "-q", "-b", "main"]);
        git(&["add", "."]);
        git(&["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "-m", "x"]);
        let store = Arc::new(Mutex::new(Store::load(&root.join("acceptance"))));
        struct Watch(Mutex<(usize, usize, bool)>);
        impl Progress for Watch {
            fn started(&self, path: &str) {
                let mut w = self.0.lock().unwrap();
                w.0 += 1;
                w.1 = w.1.max(w.0);
                // While the serial feature runs, nothing else may.
                if path.ends_with("serial.feature") && w.0 > 1 {
                    w.2 = true;
                }
            }
            fn finished(&self, _: &str, _: &str) {
                self.0.lock().unwrap().0 -= 1;
            }
        }
        let watch = Arc::new(Watch(Mutex::new((0, 0, false))));
        let chat = read_chat("p", "p", "Chat 1", &repo, &repo);
        let settings = Settings { parallel: 3, ..Settings::default() };
        let version = probe(&python, &repo, &Env { vars: Vec::new(), path: None }).version;
        let fast = version.starts_with("3.1") && version.split('.').nth(1).and_then(|m| m.parse::<u32>().ok()).is_some_and(|m| m >= 12);
        let items: Vec<RunItem> = feature_files(&repo).into_iter().map(|path| RunItem { path, line: None }).collect();
        let started = Instant::now();
        let outcome = run(
            RunRequest { fast_coverage: fast, chat: chat.clone(), items, settings, python: python.clone(), env: Env { vars: Vec::new(), path: None }, coverage: true },
            store.clone(),
            Arc::new(Mutex::new(Hashes::default())),
            Arc::new(AtomicBool::new(false)),
            watch.clone(),
        );
        eprintln!("6 features, 3 at once, sysmon {fast}: {:?}", started.elapsed());
        let mut technical: Vec<String> = outcome.technical.iter().map(|(p, _)| p.clone()).collect();
        technical.sort();
        assert_eq!(technical, vec!["features/import.feature", "features/undefined.feature"], "{:?}", outcome.technical);
        assert!(outcome.technical.iter().any(|(_, r)| r.contains("helpers_that_are_missing")), "{:?}", outcome.technical);
        assert_eq!(outcome.passed, 3);
        assert_eq!(outcome.failed, 3, "wrong fails as behaviour; import and undefined as tests");
        let (_, most, overlapped) = *watch.0.lock().unwrap();
        assert!(most > 1, "features ran at once");
        assert!(!overlapped, "the @serial feature ran alone");
        let store = store.lock().unwrap();
        let adds = &store.records("features/adds.feature")[0];
        assert_eq!(adds.mapping, "coverage");
        assert!(adds.files.contains_key("shop/money.py"), "{:?}", adds.files.keys());
        assert!(store.records("features/wrong.feature")[0].technical.is_none());
        drop(store);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn settings_are_checked() {
        assert!(Settings { shared: vec!["../x".into()], ..Settings::default() }.clean().is_err());
        assert!(Settings { python: r"tools\python.exe".into(), ..Settings::default() }.clean().is_err());
        let s = Settings { parallel: 99, shared: vec![" data\\*.csv ".into()], ..Settings::default() }.clean().unwrap();
        assert_eq!((s.parallel, s.shared[0].as_str()), (16, "data/*.csv"));
        assert_eq!(split_args(r#"--tags=~@wip -D "name=a b""#), vec!["--tags=~@wip", "-D", "name=a b"]);
    }
}
