//! What Fire Code remembers between runs: the codebases, how each finds its settings, and the window.
//!
//! One JSON file, written to a sibling and renamed so a crash mid-write leaves the old file rather
//! than half of a new one. The same rule the Node host follows for `config.json` (CLAUDE.md §15),
//! learnt there from a real corruption.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// How a codebase finds its Light Code settings.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum ConfigMode {
    /// Its own settings file, empty to begin with.
    New,
    /// An existing `config.json` used in place - the VS Code extension's, say - so edits made in
    /// either app reach the other.
    Link,
    /// A copy of an existing file, taken when the codebase was added. Independent afterwards.
    Copy,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    pub path: String,
    pub config_mode: ConfigMode,
    /// The `config.json` the host is given. For `Link` it is the source itself; otherwise it is
    /// inside this codebase's data folder.
    pub config_file: String,
    /// What it was linked to or copied from, for the settings dialog to say.
    #[serde(default)]
    pub config_source: Option<String>,
    #[serde(default)]
    pub keep_awake: bool,
    #[serde(default)]
    pub last_used: u64,
    /// An accent chosen for this codebase in its own Appearance tab; Fire Code's when absent. Kept here,
    /// not in the config file, which may be linked to VS Code's.
    #[serde(default)]
    pub accent: Option<String>,
    /// Chats beyond the first, each its own agent on the same folder, settings and keys. The first
    /// chat is the codebase itself (runtime key = project id); these are `<id>~<chat id>`.
    #[serde(default)]
    pub chats: Vec<Chat>,
    /// The first chat's name, once renamed; "Chat 1" until then. The others keep theirs in `chats`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub first_chat_name: Option<String>,
    /// Set when the codebase is folders on a JupyterHub server; `path` is then the local copy.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hub: Option<crate::hub::HubSettings>,
    /// Chats put away with "Archive": stopped, out of the tabs, history kept in their folder, and
    /// offered by New chat to open again. Newest last.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub archived: Vec<ArchivedChat>,
    /// The highest chat number ever handed out. Numbers are never reused: a new chat given the
    /// number of a closed one opened that chat's folder, and so its old conversation - reported as
    /// "a new chat always shows the previous chat".
    #[serde(default)]
    pub last_chat: u32,
    /// Fire Open Code: the Fire Code codebase this one was taken from. Its codebase folder (instructions, memory,
    /// venv, checkpoint objects) is then Fire Code's, so both apps see the same.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fire_code: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ArchivedChat {
    pub id: u32,
    pub name: String,
    #[serde(default)]
    pub archived_at: u64,
    /// A branch chat keeps its folder and branch while archived, so it opens again on them.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub branch: Option<String>,
}

impl Project {
    /// The number for a new, blank chat: above every chat open, archived, ever handed out, or
    /// with a folder on disk (`on_disk`, from chats closed before numbers were remembered).
    pub fn next_chat_id(&self, on_disk: &[u32]) -> u32 {
        let highest = self
            .chats
            .iter()
            .map(|c| c.id)
            .chain(self.archived.iter().map(|c| c.id))
            .chain(on_disk.iter().copied())
            .chain([self.last_chat, 1])
            .max()
            .unwrap_or(1);
        highest + 1
    }
}

/// The chat numbers that have a folder under a codebase's `chats` folder.
pub fn chat_numbers_on_disk(project_dir: &Path) -> Vec<u32> {
    fs::read_dir(project_dir.join("chats"))
        .map(|entries| entries.flatten().filter_map(|e| e.file_name().to_str().and_then(|n| n.parse::<u32>().ok())).collect())
        .unwrap_or_default()
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Chat {
    pub id: u32,
    pub name: String,
    /// A branch chat's own folder (a git worktree, branches.rs); absent: the codebase's folder.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
    /// The branch checked out there, shown under the chat's name. Renaming the chat never changes it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub branch: Option<String>,
}

/// The short name each codebase is mentioned by in another's chat - `@payments-api:src/app.py`:
/// its sidebar name in lower case, anything but letters, digits, `.`, `_` and `-` turned into `-`,
/// and `-2`, `-3` added when two would collide. Computed from the whole list so every host agrees.
pub fn mention_names(projects: &[Project]) -> Vec<(String, String)> {
    let mut taken: Vec<String> = Vec::new();
    projects
        .iter()
        .map(|p| {
            let mut slug: String = p
                .name
                .to_lowercase()
                .chars()
                .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') { c } else { '-' })
                .collect();
            while slug.contains("--") {
                slug = slug.replace("--", "-");
            }
            let mut slug = slug.trim_matches(|c| c == '-' || c == '.').to_string();
            if slug.len() < 2 || !slug.chars().next().is_some_and(|c| c.is_ascii_alphanumeric()) {
                slug = format!("codebase-{slug}").trim_end_matches('-').to_string();
            }
            let mut name = slug.clone();
            let mut n = 2;
            while taken.contains(&name) {
                name = format!("{slug}-{n}");
                n += 1;
            }
            taken.push(name.clone());
            (p.id.clone(), name)
        })
        .collect()
}

/// The codebase a runtime key belongs to: `abc` and `abc~2` are both codebase `abc`.
pub fn project_of(key: &str) -> &str {
    key.split('~').next().unwrap_or(key)
}

/// The chat part of a runtime key, for the extra chats; None for a codebase's first chat.
pub fn chat_of(key: &str) -> Option<&str> {
    key.split_once('~').map(|(_, chat)| chat)
}

/// Which tab is shown when chat `chat` of this codebase is closed: the one to its right, else the one to
/// its left - as a browser does. Tabs run first chat, then the others in order (shell.js `chatKeys`).
/// It used to be the first chat, wherever the closed one was.
pub fn tab_after_close(p: &Project, chat: u32) -> String {
    let keys: Vec<String> = std::iter::once(p.id.clone()).chain(p.chats.iter().map(|c| format!("{}~{}", p.id, c.id))).collect();
    let closed = format!("{}~{}", p.id, chat);
    match keys.iter().position(|k| *k == closed) {
        Some(at) => keys.get(at + 1).or_else(|| at.checked_sub(1).and_then(|i| keys.get(i))).cloned().unwrap_or_else(|| p.id.clone()),
        None => p.id.clone(),
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct WindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
}

/// Fonts for every chat (asked for: "in fire code if this setup is done for one chat, it should be reflecting in all
/// the chats"). Family names come from a chat page, so `sanitized` keeps only what is safe inside a CSS value.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct FontChoice {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub family: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code_family: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<f64>,
}

impl FontChoice {
    pub fn sanitized(&self) -> FontChoice {
        let name = |value: &Option<String>| {
            value.as_ref().and_then(|text| {
                let clean: String = text.chars().filter(|c| !matches!(*c, '"' | '\\' | ';' | '{' | '}' | '<' | '>') && !c.is_control()).collect();
                let clean = clean.trim().to_string();
                if clean.is_empty() || clean.chars().count() > 100 { None } else { Some(clean) }
            })
        };
        FontChoice {
            family: name(&self.family),
            code_family: name(&self.code_family),
            size: self.size.filter(|s| s.is_finite() && *s >= 9.0 && *s <= 24.0),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Minutes an idle codebase stays awake. 0 means never sleep.
    pub sleep_minutes: u32,
    /// Minutes a hidden, idle chat page stays loaded; its agent keeps running. 0 means never unload.
    pub unload_minutes: u32,
    pub sidebar_hidden: bool,
    pub sidebar_width: u32,
    pub last_project: Option<String>,
    /// Start the most recently used codebases at launch, so they are ready before they are clicked. Off unless chosen:
    /// every codebase started is a host, its MCP servers and (Fire Open Code) an OpenCode server. Saved under a new name
    /// in Fire Code 0.142.0 (was `startRecent`, on), so every install starts light once.
    pub start_at_launch: bool,
    /// Keep the next chat of the codebase on screen started, so + opens at once (spare.rs). Off unless chosen, for the
    /// same reason; was `warmChat` (on) before Fire Code 0.142.0.
    pub keep_chat_ready: bool,
    /// Start an agent again by itself when it stops unexpectedly (restart.rs): at most three times in ten minutes.
    /// On unless switched off since Fire Code 0.183.0 (asked for). Under a new name, because every settings file saved
    /// before then holds `autoRestart: false` whether or not anyone chose it.
    #[serde(rename = "restartStoppedAgents")]
    pub auto_restart: bool,
    /// Windows notifications when a background agent finishes or needs you.
    pub notifications: bool,
    /// system, light or dark. Every codebase's chat pane follows it.
    pub theme: String,
    /// The accent colour, #rrggbb. Every pane follows it too; role colours stay each pane's own.
    pub accent: String,
    /// The chat font, the code font and the text size, chosen in any chat's Appearance tab; every chat follows them.
    pub font: FontChoice,
    /// Let each codebase's assistant read any drive or share and write anywhere, asking every time
    /// it writes outside the codebase. On by default; the floor in core's `fs/reach.ts` always holds.
    pub reach_anywhere: bool,
    /// Folders put in front of PATH for every agent Fire Code starts, first one first. `%NAME%` expands.
    pub path_prefix: Vec<String>,
    /// Variables every agent Fire Code starts is given; a value may come from a saved credential.
    pub env: Vec<crate::environment::EnvVar>,
    /// A .cmd, .bat or .ps1 run when Fire Code starts; the environment it leaves is given to every agent.
    pub startup_script: Option<String>,
    /// Fire Open Code: the OpenCode to run, chosen with Browse (a program, npm's launcher, or its folder). Unset means
    /// `FIRE_OPEN_CODE_OPENCODE`, then PATH.
    pub opencode_program: Option<String>,
    pub window: Option<WindowBounds>,
    /// Fire Open Code: the codebases taken from Fire Code whose chat tabs were brought over once by themselves
    /// (`take_fire_code_chats`) - so a codebase taken before that existed gets them, and a tab closed here later stays closed.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub fire_code_chats: Vec<String>,
    /// One settings file for every chat of every codebase (Settings → General), chosen from the files codebases already
    /// use. Unset: each codebase uses its own, as before. Set: Fire Code works out uv, the Python environment and every
    /// MCP server's tools once when it starts (`App::prepare`), and every chat reads that instead of finding out again.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub global_config: Option<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            sleep_minutes: 30,
            unload_minutes: 5,
            sidebar_hidden: false,
            sidebar_width: 264,
            last_project: None,
            start_at_launch: false,
            keep_chat_ready: false,
            auto_restart: true,
            notifications: true,
            theme: "system".into(),
            // Fire Open Code starts in OpenCode's own blue, so the window, the panel and OpenCode's web page match.
            accent: if crate::edition::open_code() { "#3b5cf6".into() } else { "#f26b1d".into() },
            font: FontChoice::default(),
            reach_anywhere: true,
            path_prefix: Vec::new(),
            env: Vec::new(),
            startup_script: None,
            opencode_program: None,
            window: None,
            fire_code_chats: Vec::new(),
            global_config: None,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct State {
    pub projects: Vec<Project>,
    pub settings: Settings,
}

/// Earlier names of this app's data folder, newest first.
const PREVIOUS_NAMES: [&str; 2] = ["sun-code", "sun-light-code"];

/// Where everything lives. `%LOCALAPPDATA%\fire-code`, because none of it should roam.
#[derive(Clone)]
pub struct Paths {
    pub root: PathBuf,
}

impl Paths {
    pub fn new() -> Paths {
        if let Some(home) = std::env::var_os(crate::edition::home_variable()) {
            return Paths { root: PathBuf::from(home) };
        }
        let Some(local) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) else {
            return Paths { root: PathBuf::from(format!(".{}", crate::edition::folder())) };
        };
        let root = local.join(crate::edition::folder());
        // Fire Code was Sun Code (0.5.x) and before that Sun Light Code. The newest earlier folder
        // moves across once, keeping the vault, the codebases and their chats. If the move cannot
        // happen - the old app is still open - that folder is used where it is, and the move is
        // tried again next launch.
        if !root.exists() && !crate::edition::open_code() {
            for name in PREVIOUS_NAMES {
                let old = local.join(name);
                if old.join("state.json").is_file() {
                    if std::fs::rename(&old, &root).is_err() {
                        return Paths { root: old };
                    }
                    break;
                }
            }
        }
        Paths { root }
    }

    /// The folders this data may have lived in under earlier names, for rewriting paths saved inside them.
    pub fn previous_roots(&self) -> Vec<PathBuf> {
        let Some(local) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) else { return Vec::new() };
        if self.root != local.join("fire-code") || crate::edition::open_code() {
            return Vec::new();
        }
        PREVIOUS_NAMES.iter().map(|name| local.join(name)).collect()
    }
    pub fn state_file(&self) -> PathBuf {
        self.root.join("state.json")
    }
    /// One file for every codebase, so a key is entered once. The host re-reads it when another
    /// process has changed it.
    pub fn secrets_file(&self) -> PathBuf {
        self.root.join("secrets.json")
    }
    /// Where the vault lives: Fire Code's, when Fire Open Code shares it (`edition::fire_code_root`), else here.
    pub fn vault_paths(&self) -> Paths {
        match crate::edition::fire_code_root() {
            Some(root) => Paths { root },
            None => self.clone(),
        }
    }
    /// Where bucket folders are copied - shared with Fire Code when its vault is, so a synced tool is the same file
    /// (and the same approval) in both.
    pub fn mirrors(&self) -> PathBuf {
        self.vault_paths().root.join("mirrors")
    }
    /// Where a JupyterHub codebase's local copy lives: beside Fire Code's data folder, not inside it.
    ///
    /// Inside was the first version (0.8.0), and it was wrong: the whole data folder is on the
    /// credential floor (`fs/reach.ts`) because it holds the vault, so the Rust file tools and the
    /// fast search refused to look at a hub codebase's own files.
    pub fn hub_copy(&self, project_id: &str) -> PathBuf {
        let name = self.root.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "fire-code".into());
        self.root.with_file_name(format!("{name}-hub")).join(project_id)
    }
    /// A codebase's data folder; an extra chat keeps its history in a folder of its own inside it.
    pub fn project_dir(&self, key: &str) -> PathBuf {
        let base = self.root.join("projects").join(project_of(key));
        match chat_of(key) {
            Some(chat) => base.join("chats").join(chat),
            None => base,
        }
    }
    /// What every chat on one codebase shares: checkpoint objects, the created Python venv, index
    /// bookkeeping and the codebase instructions. Each was kept per chat, so every new chat added
    /// another copy of the codebase's snapshots and another venv.
    pub fn codebase_dir(&self, key: &str) -> PathBuf {
        self.root.join("projects").join(project_of(key)).join("codebase")
    }
    /// The codebase instructions every chat on it is told. The host reads the same file
    /// (`agent/codebaseInstructions.ts`): `<codebase dir>/instructions/codebase-instructions.md`.
    /// The app uses `State::instructions_file`, which knows a codebase taken from Fire Code.
    #[cfg(test)]
    pub fn instructions_file(&self, key: &str) -> PathBuf {
        self.codebase_dir(key).join("instructions").join("codebase-instructions.md")
    }
    /// What every codebase's chats share when they all run on one settings file (`Settings::global_config`).
    pub fn shared_cache(&self) -> PathBuf {
        self.root.join("shared-cache")
    }
    pub fn webview_dir(&self) -> PathBuf {
        self.root.join("webview")
    }
    pub fn log_file(&self, id: &str) -> PathBuf {
        self.project_dir(id).join("host.log")
    }
}

impl State {
    /// A codebase's shared folder (`Paths::codebase_dir`), or Fire Code's when it was taken from Fire Code
    /// (`Project::fire_code`) and Fire Code's data is shared (`edition::fire_code_root`).
    pub fn codebase_dir(&self, paths: &Paths, key: &str) -> PathBuf {
        let fire_code = self.project(key).and_then(|p| p.fire_code.clone());
        match (fire_code, crate::edition::fire_code_root()) {
            (Some(id), Some(root)) => Paths { root }.codebase_dir(&id),
            _ => paths.codebase_dir(key),
        }
    }
    /// The settings file a chat of this codebase runs on: the one for every codebase when it is chosen and still there,
    /// else the codebase's own.
    pub fn config_file(&self, key: &str) -> String {
        if let Some(global) = self.global_config() {
            return global;
        }
        self.project(key).map(|p| p.config_file.clone()).unwrap_or_default()
    }
    /// The one settings file for every codebase, when chosen and the file exists (a deleted file falls back to each
    /// codebase's own rather than starting every agent on nothing).
    pub fn global_config(&self) -> Option<String> {
        self.settings.global_config.clone().filter(|file| !file.trim().is_empty() && Path::new(file).is_file())
    }
    pub fn instructions_file(&self, paths: &Paths, key: &str) -> PathBuf {
        self.codebase_dir(paths, key).join("instructions").join("codebase-instructions.md")
    }

    pub fn load(paths: &Paths) -> State {
        let file = paths.state_file();
        match fs::read_to_string(&file) {
            Ok(text) => match serde_json::from_str::<State>(&text) {
                Ok(state) => state,
                Err(_) => {
                    // Kept aside rather than overwritten: it is the user's list of codebases, and a
                    // bad file is something to look at, not to lose.
                    let _ = fs::rename(&file, file.with_extension("json.damaged"));
                    State::default()
                }
            },
            Err(_) => State::default(),
        }
    }

    /// Settings files kept in the data folder were saved with its old path; after the folder moved
    /// they are found under the new one. True when something changed.
    pub fn rebase(&mut self, old: &Path, new: &Path) -> bool {
        let old_text = old.to_string_lossy().to_string();
        let mut changed = false;
        for p in &mut self.projects {
            let n = old_text.len();
            let under = p.config_file.len() > n
                && p.config_file.is_char_boundary(n)
                && p.config_file[..n].eq_ignore_ascii_case(&old_text)
                && p.config_file[n..].starts_with(['\\', '/']);
            if under {
                p.config_file = format!("{}{}", new.to_string_lossy(), &p.config_file[n..]);
                changed = true;
            }
        }
        changed
    }

    pub fn save(&self, paths: &Paths) {
        let file = paths.state_file();
        if let Some(parent) = file.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let Ok(text) = serde_json::to_string_pretty(self) else { return };
        let temp = file.with_extension("json.tmp");
        if fs::write(&temp, text).is_ok() {
            replace_file(&temp, &file);
        }
    }

    /// The codebase for a project id or a chat's runtime key.
    pub fn project(&self, key: &str) -> Option<&Project> {
        let id = project_of(key);
        self.projects.iter().find(|p| p.id == id)
    }
    /// A codebase named in the monitoring setup shared with Fire Code (`monitor::setup_root`): by this app's id, or by
    /// Fire Code's for a codebase taken from Fire Code (`Project::fire_code`).
    pub fn shared_project(&self, id: &str) -> Option<&Project> {
        self.project(id).or_else(|| self.projects.iter().find(|p| p.fire_code.as_deref() == Some(id)))
    }
    /// The id the shared setup keeps for one of this app's codebases: Fire Code's own, for one taken from Fire Code.
    pub fn shared_id(&self, id: &str) -> String {
        match self.shared_project(id) {
            Some(p) => p.fire_code.clone().filter(|_| crate::edition::fire_code_root().is_some()).unwrap_or_else(|| p.id.clone()),
            None => id.to_string(),
        }
    }
    pub fn project_mut(&mut self, key: &str) -> Option<&mut Project> {
        let id = project_of(key);
        self.projects.iter_mut().find(|p| p.id == id)
    }
    /// Whether this runtime key names a chat that exists: the codebase itself, or one of its chats.
    pub fn has_chat(&self, key: &str) -> bool {
        match (self.project(key), chat_of(key)) {
            (None, _) => false,
            (Some(_), None) => true,
            (Some(p), Some(chat)) => p.chats.iter().any(|c| c.id.to_string() == chat),
        }
    }
    /// The folder a chat works in: its branch folder when it has one, else the codebase's.
    pub fn chat_folder(&self, key: &str) -> Option<String> {
        let p = self.project(key)?;
        let own = chat_of(key).and_then(|c| p.chats.iter().find(|chat| chat.id.to_string() == c)).and_then(|chat| chat.folder.clone());
        Some(own.unwrap_or_else(|| p.path.clone()))
    }
    /// Every runtime key of a codebase: its first chat, then the others.
    pub fn chat_keys(&self, id: &str) -> Vec<String> {
        match self.project(id) {
            None => Vec::new(),
            Some(p) => std::iter::once(p.id.clone()).chain(p.chats.iter().map(|c| format!("{}~{}", p.id, c.id))).collect(),
        }
    }
    /// A notification's title: the codebase, and the chat when it is not the first or has been renamed.
    pub fn chat_title(&self, key: &str) -> Option<String> {
        let p = self.project(key)?;
        let chat = match chat_of(key) {
            Some(chat) => p.chats.iter().find(|c| c.id.to_string() == chat).map(|c| c.name.clone()),
            None => p.first_chat_name.clone(),
        };
        Some(match chat {
            Some(name) => format!("{} · {}", p.name, name),
            None => p.name.clone(),
        })
    }
}

/// A whole file through a sibling and a rename: a chat reading it mid-save sees the old text or the new.
pub fn write_atomic(file: &Path, text: &str) -> Result<(), String> {
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Could not create {}: {e}", parent.display()))?;
    }
    let temp = file.with_extension(format!("{}.tmp", std::process::id()));
    fs::write(&temp, text).map_err(|e| format!("Could not write {}: {e}", temp.display()))?;
    replace_file(&temp, file);
    if temp.exists() {
        let _ = fs::remove_file(&temp);
        return Err(format!("Could not replace {}: another program has it open.", file.display()));
    }
    Ok(())
}

/// Rename over the target, retrying briefly. Windows refuses a rename over a file another program
/// has open for that moment (antivirus, an indexer), which `replaceFile` in core answers the same way.
fn replace_file(from: &Path, to: &Path) {
    for _ in 0..30 {
        if fs::rename(from, to).is_ok() {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    let _ = fs::remove_file(from);
}

pub fn now_millis() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// A short id that sorts by creation and never repeats on one machine.
/// A codebase's id. The count is what makes it unique: several are added in one go ("Use my Fire Code codebases", a
/// setup import), and by the clock alone those added in one millisecond had one id between them - selecting any of them
/// selected all, and each worked in the first one's folder (reported).
pub fn new_id() -> String {
    static COUNT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    let count = COUNT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    format!("p{:x}{:04x}{count:x}", now_millis(), std::process::id() as u16 ^ (now_millis() as u16).rotate_left(7))
}

/// Gives codebases that share an id one each. The first keeps it, with the chats and folder made under it - every
/// lookup found the first. True when something was changed.
pub fn separate_shared_ids(projects: &mut [Project]) -> bool {
    let mut seen = std::collections::HashSet::new();
    let mut changed = false;
    for p in projects {
        if !seen.insert(p.id.clone()) {
            p.id = new_id();
            // Chats made for it were filed under the shared id, so they are the first one's.
            p.chats.clear();
            p.archived.clear();
            p.last_chat = 0;
            seen.insert(p.id.clone());
            changed = true;
        }
    }
    changed
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project(id: &str, chats: &[u32]) -> Project {
        Project {
            id: id.into(),
            name: "Payments".into(),
            path: "D:/work/payments".into(),
            config_mode: ConfigMode::New,
            config_file: "config.json".into(),
            config_source: None,
            keep_awake: false,
            last_used: 0,
            accent: None,
            chats: chats.iter().map(|&n| Chat { id: n, name: format!("Chat {n}"), folder: None, branch: None }).collect(),
            first_chat_name: None,
            hub: None,
            archived: Vec::new(),
            last_chat: 0,
            fire_code: None,
        }
    }

    // Asked for: restarting stopped agents is on by default - also where an earlier version saved it as off, unasked.
    #[test]
    fn restarting_agents_is_on_unless_switched_off() {
        assert!(Settings::default().auto_restart);
        let earlier: Settings = serde_json::from_str(r#"{"autoRestart":false,"sleepMinutes":10}"#).unwrap();
        assert!(earlier.auto_restart && earlier.sleep_minutes == 10);
        let chosen: Settings = serde_json::from_str(r#"{"restartStoppedAgents":false}"#).unwrap();
        assert!(!chosen.auto_restart);
        assert!(serde_json::to_string(&chosen).unwrap().contains(r#""restartStoppedAgents":false"#));
    }

    // The monitoring setup shared by Fire Code and Fire Open Code names codebases as Fire Code does; a codebase taken
    // from Fire Code remembers that id (`fire_code`), so either id finds it.
    #[test]
    fn a_codebase_named_in_the_shared_setup_is_found_by_its_own_id_or_by_fire_codes() {
        let mut taken = project("oc1", &[]);
        taken.fire_code = Some("fc7".into());
        let state = State { projects: vec![project("own", &[]), taken], ..State::default() };
        assert_eq!(state.shared_project("oc1").map(|p| p.id.as_str()), Some("oc1"));
        assert_eq!(state.shared_project("fc7").map(|p| p.id.as_str()), Some("oc1"));
        assert_eq!(state.shared_project("own").map(|p| p.id.as_str()), Some("own"));
        assert!(state.shared_project("unknown").is_none());
        // In Fire Code itself (no Fire Code folder to share), an id stays as it is.
        assert_eq!(state.shared_id("own"), "own");
        assert_eq!(state.shared_id("nobody"), "nobody");
    }

    #[test]
    fn closing_a_chat_shows_the_tab_beside_it() {
        // Tabs: abc, abc~2, abc~5, abc~3.
        let p = project("abc", &[2, 5, 3]);
        assert_eq!(tab_after_close(&p, 5), "abc~3", "the one to its right");
        assert_eq!(tab_after_close(&p, 2), "abc~5");
        assert_eq!(tab_after_close(&p, 3), "abc~5", "the last closes to its left");
        assert_eq!(tab_after_close(&project("abc", &[2]), 2), "abc", "the only extra chat closes to the first");
        assert_eq!(tab_after_close(&p, 9), "abc", "not a tab: the first");
    }

    #[test]
    fn a_new_chat_never_reuses_a_number() {
        let mut p = project("abc", &[2, 3]);
        assert_eq!(p.next_chat_id(&[]), 4);
        // Chat 3 closed: its number is still remembered, so its old folder is never opened as new.
        p.chats.retain(|c| c.id != 3);
        p.last_chat = 3;
        assert_eq!(p.next_chat_id(&[]), 4);
        // Archived chats and folders left by chats closed before this was remembered count too.
        p.archived.push(ArchivedChat { id: 7, name: "Chat 7".into(), archived_at: 0, folder: None, branch: None });
        assert_eq!(p.next_chat_id(&[]), 8);
        assert_eq!(p.next_chat_id(&[12, 5]), 13);
        assert_eq!(project("x", &[]).next_chat_id(&[]), 2);
    }

    #[test]
    fn chat_folders_on_disk_are_found_by_number() {
        let dir = std::env::temp_dir().join(format!("fire-chats-{}", now_millis()));
        fs::create_dir_all(dir.join("chats").join("4")).unwrap();
        fs::create_dir_all(dir.join("chats").join("not-a-chat")).unwrap();
        let mut found = chat_numbers_on_disk(&dir);
        found.sort();
        assert_eq!(found, vec![4]);
        assert!(chat_numbers_on_disk(&dir.join("missing")).is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn codebases_added_together_have_an_id_each() {
        let ids: std::collections::HashSet<String> = (0..500).map(|_| new_id()).collect();
        assert_eq!(ids.len(), 500);
    }

    /// The office's state: seven codebases taken from Fire Code at once, six of them with one id.
    #[test]
    fn codebases_left_with_one_id_are_separated_and_keep_their_own_folders() {
        let mut list: Vec<Project> = (1..=7)
            .map(|n| Project { path: format!("D:/work/code{n}"), ..project(if n == 1 { "p1" } else { "p2" }, if n == 2 { &[2, 3] } else { &[] }) })
            .collect();
        assert!(separate_shared_ids(&mut list));
        let state = State { projects: list, ..State::default() };
        let ids: std::collections::HashSet<&str> = state.projects.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids.len(), 7);
        for p in &state.projects {
            assert_eq!(state.chat_folder(&p.id).as_deref(), Some(p.path.as_str()));
        }
        assert_eq!(state.projects[1].id, "p2");
        assert_eq!(state.projects[1].chats.len(), 2);
        let mut again = state.projects.clone();
        assert!(!separate_shared_ids(&mut again));
    }

    #[test]
    fn a_chat_key_names_its_codebase_and_its_own_folder() {
        assert_eq!(project_of("abc~3"), "abc");
        assert_eq!(project_of("abc"), "abc");
        assert_eq!(chat_of("abc"), None);
        let paths = Paths { root: PathBuf::from("R") };
        assert_eq!(paths.project_dir("abc"), PathBuf::from("R").join("projects").join("abc"));
        assert_eq!(paths.project_dir("abc~3"), PathBuf::from("R").join("projects").join("abc").join("chats").join("3"));
    }

    #[test]
    fn only_chats_that_exist_are_chats() {
        let state = State { projects: vec![project("abc", &[2, 3])], settings: Settings::default() };
        assert!(state.has_chat("abc"));
        assert!(state.has_chat("abc~3"));
        assert!(!state.has_chat("abc~4"));
        assert!(!state.has_chat("zzz"));
        assert_eq!(state.chat_keys("abc"), vec!["abc", "abc~2", "abc~3"]);
        assert_eq!(state.chat_title("abc~2").as_deref(), Some("Payments · Chat 2"));
        assert_eq!(state.chat_title("abc").as_deref(), Some("Payments"));
    }

    #[test]
    fn settings_files_follow_the_data_folder_when_it_moves() {
        let mut p = project("abc", &[]);
        p.config_file = r"C:\Users\a\AppData\Local\Sun-Light-Code\projects\abc\config.json".into();
        let mut linked = project("def", &[]);
        linked.config_file = r"C:\Users\a\AppData\Roaming\Code\config.json".into();
        let mut lookalike = project("ghi", &[]);
        lookalike.config_file = r"C:\Users\a\AppData\Local\sun-light-code-old\config.json".into();
        let mut state = State { projects: vec![p, linked, lookalike], settings: Settings::default() };
        let old = PathBuf::from(r"C:\Users\a\AppData\Local\sun-light-code");
        let new = PathBuf::from(r"C:\Users\a\AppData\Local\fire-code");
        assert!(state.rebase(&old, &new));
        assert_eq!(state.projects[0].config_file, r"C:\Users\a\AppData\Local\fire-code\projects\abc\config.json");
        assert_eq!(state.projects[1].config_file, r"C:\Users\a\AppData\Roaming\Code\config.json");
        assert_eq!(state.projects[2].config_file, r"C:\Users\a\AppData\Local\sun-light-code-old\config.json");
        assert!(!state.rebase(&old, &new));
    }

    #[test]
    fn the_instructions_file_is_where_the_host_reads_it() {
        // Two programs, one file: the dialog here writes it, every chat's host reads it each turn.
        let core = include_str!("../../../../packages/core/src/agent/codebaseInstructions.ts");
        assert!(core.contains("export const CODEBASE_INSTRUCTIONS_FILE = 'codebase-instructions.md'"));
        assert!(core.contains("path.join(options.codebaseDir, 'instructions', CODEBASE_INSTRUCTIONS_FILE)"));
        let paths = Paths { root: PathBuf::from("R") };
        let expected = PathBuf::from("R").join("projects").join("abc").join("codebase").join("instructions").join("codebase-instructions.md");
        assert_eq!(paths.instructions_file("abc"), expected);
        // Every chat of the codebase reads the same one.
        assert_eq!(paths.instructions_file("abc~3"), expected);
    }

    #[test]
    fn a_saved_project_without_chats_still_loads() {
        let json = r#"{"id":"abc","name":"P","path":"D:/p","configMode":"new","configFile":"c.json"}"#;
        let p: Project = serde_json::from_str(json).unwrap();
        assert!(p.chats.is_empty());
    }
}

#[cfg(test)]
mod mention_name_tests {
    use super::*;

    fn named(name: &str) -> Project {
        Project {
            id: name.into(),
            name: name.into(),
            path: "D:/x".into(),
            config_mode: ConfigMode::New,
            config_file: "c.json".into(),
            config_source: None,
            keep_awake: false,
            last_used: 0,
            accent: None,
            chats: Vec::new(),
            first_chat_name: None,
            hub: None,
            archived: Vec::new(),
            last_chat: 0,
            fire_code: None,
        }
    }

    #[test]
    fn the_first_chat_can_be_named_and_older_state_still_loads() {
        let mut payments = named("Payments");
        payments.chats.push(Chat { id: 2, name: "Chat 2".into(), folder: None, branch: None });
        let mut state = State { projects: vec![payments], ..Default::default() };
        assert_eq!(state.chat_title("Payments").as_deref(), Some("Payments"));
        state.projects[0].first_chat_name = Some("Reports".into());
        assert_eq!(state.chat_title("Payments").as_deref(), Some("Payments · Reports"));
        assert_eq!(state.chat_title("Payments~2").as_deref(), Some("Payments · Chat 2"));
        // Saved by 0.28 and earlier: no field, so no name.
        let old: Project = serde_json::from_str(r#"{"id":"p","name":"P","path":"D:/p","configMode":"new","configFile":"c.json"}"#).unwrap();
        assert_eq!(old.first_chat_name, None);
        assert!(!serde_json::to_string(&old).unwrap().contains("firstChatName"));
    }

    #[test]
    fn short_names_people_can_type() {
        let projects = [named("Payments API"), named("payments-api"), named("Report Jobs (old)"), named("x"), named("中文")];
        let names: Vec<String> = mention_names(&projects).into_iter().map(|(_, n)| n).collect();
        assert_eq!(names, vec!["payments-api", "payments-api-2", "report-jobs-old", "codebase-x", "codebase"]);
    }
}

#[cfg(test)]
mod font_tests {
    use super::*;

    #[test]
    fn a_font_from_a_chat_page_is_made_safe_for_css() {
        let chosen = FontChoice { family: Some("Cascadia \"Code\"; } body{".into()), code_family: Some("   ".into()), size: Some(30.0) }.sanitized();
        assert_eq!(chosen.family.as_deref(), Some("Cascadia Code  body"));
        assert_eq!(chosen.code_family, None);
        assert_eq!(chosen.size, None);
        assert_eq!(FontChoice { size: Some(15.5), ..Default::default() }.sanitized().size, Some(15.5));
    }

    #[test]
    fn settings_saved_before_fonts_existed_still_load() {
        let settings: Settings = serde_json::from_str(r##"{"theme":"dark","accent":"#112233"}"##).unwrap();
        assert_eq!(settings.font, FontChoice::default());
        let with: Settings = serde_json::from_str(r#"{"font":{"family":"Segoe UI","size":15}}"#).unwrap();
        assert_eq!(with.font.family.as_deref(), Some("Segoe UI"));
    }
}

#[cfg(test)]
mod fire_code_sharing {
    use super::*;

    /// Fire Open Code shares Fire Code's vault, bucket copies and - for a codebase taken from Fire Code - its codebase
    /// folder, so skills, tools, approvals, instructions and memory are the same ones. Fire Code itself never does.
    #[test]
    fn a_codebase_taken_from_fire_code_uses_fire_codes_folder() {
        let fire = std::env::temp_dir().join(format!("foc-share-{}", std::process::id()));
        std::fs::create_dir_all(&fire).unwrap();
        std::fs::write(fire.join("vault.key"), b"k").unwrap();
        std::env::set_var("FIRE_OPEN_CODE", "1");
        std::env::set_var("FIRE_CODE_HOME", &fire);
        let mine = Paths { root: PathBuf::from("R") };
        let make = |id: &str, fire_code: Option<&str>| -> Project {
            serde_json::from_value(serde_json::json!({ "id": id, "name": id, "path": "C:/x", "configMode": "new", "configFile": "c.json", "fireCode": fire_code })).unwrap()
        };
        let taken = make("t", Some("fc1"));
        let own = make("o", None);
        let state = State { projects: vec![taken, own], settings: Settings::default() };
        if crate::edition::open_code() {
            assert_eq!(mine.vault_paths().root, fire);
            assert_eq!(mine.mirrors(), fire.join("mirrors"));
            assert_eq!(state.codebase_dir(&mine, "t"), fire.join("projects").join("fc1").join("codebase"));
            assert_eq!(state.codebase_dir(&mine, "t~2"), fire.join("projects").join("fc1").join("codebase"));
        }
        assert_eq!(state.codebase_dir(&mine, "o"), mine.codebase_dir("o"));
        let _ = std::fs::remove_dir_all(&fire);
    }
}