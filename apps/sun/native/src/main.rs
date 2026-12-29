//! Fire Code: several codebases, each with its own Light Code agent, in one Windows window.
//!
//! The window is a WebView2 page (`ui/`) holding a sidebar and one frame per codebase. Each frame
//! is the ordinary Light Code browser UI, served by a Light Code Node host this process starts for
//! that codebase. So every tool and feature is the one the Node host already has, every agent runs
//! in its own process - truly in parallel, unaffected by which chat is on screen - and Fire Code itself is
//! only the window, the supervisor and the Windows integration.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod acceptance;
mod acceptance_app;
mod configs;
mod environment;
mod gherkin;
mod files;
mod freeze;
mod branches;
mod git;
mod hub;
mod reports;
mod host;
mod edition;
mod editors;
mod opencode_app;
mod spare;
mod keeper;
mod cli;
mod pty;
mod agents;
mod agentic;
mod monitor;
mod monitoring;
mod alerts;
mod prepare;
mod state;
mod system;
mod share;
mod restart;
mod setup;
mod vault;

use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::{json, Value};
use tao::dpi::{LogicalSize, PhysicalPosition, PhysicalSize};
use tao::event::{Event, StartCause, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy};
use tao::platform::windows::IconExtWindows;
use tao::window::{Icon, Theme, Window, WindowBuilder};
use wry::http::{header, Request, Response, StatusCode};
use wry::{NewWindowResponse, PermissionKind, PermissionResponse, WebContext, WebView, WebViewBuilder, WebViewBuilderExtWindows};

use host::{HostEvent, HostProcess, LaunchSpec};
use state::{ConfigMode, Paths, Project, State};

const VERSION: &str = env!("CARGO_PKG_VERSION");
/// WebView2 options. Every webview sharing the data folder must be created with the same ones, or WebView2 refuses
/// the second - which is how a monitor's grid window once failed to open.
/// ui/opencode-web-theme.js, run in every frame of the main window under Fire Open Code.
const OPENCODE_WEB_THEME: &str = include_str!("../ui/opencode-web-theme.js");

const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disk-cache-size=33554432";
/// What the page's own origin is on Windows, where wry maps `sun://` to `http://sun.localhost`.
const SHELL_ORIGIN: &str = "http://sun.localhost";

const INDEX_HTML: &str = include_str!("../ui/index.html");
const SHELL_CSS: &str = include_str!("../ui/shell.css");
const SHELL_JS: &str = include_str!("../ui/shell.js");
const MONITOR_HTML: &str = include_str!("../ui/monitor.html");
const ALERTS_HTML: &str = include_str!("../ui/alerts.html");
const ALERTS_CSS: &str = include_str!("../ui/alerts.css");
const ALERTS_JS: &str = include_str!("../ui/alerts.js");
const MONITOR_CSS: &str = include_str!("../ui/monitor.css");
const MONITOR_JS: &str = include_str!("../ui/monitor.js");
const ACCEPTANCE_HTML: &str = include_str!("../ui/acceptance.html");
const ACCEPTANCE_CSS: &str = include_str!("../ui/acceptance.css");
const ACCEPTANCE_JS: &str = include_str!("../ui/acceptance.js");
const FIRE_CODE_ICON_PNG: &[u8] = include_bytes!("../assets/icon-256.png");
// Fire Open Code's mark: black and orange, fixed (it does not follow the accent).
const OPEN_CODE_ICON_PNG: &[u8] = include_bytes!("../assets/open-code-256.png");

/// The app's own icon as a PNG: notifications, the app identity, the page's `/icon.png`.
fn icon_png() -> &'static [u8] {
    if edition::open_code() {
        OPEN_CODE_ICON_PNG
    } else {
        FIRE_CODE_ICON_PNG
    }
}
// xterm.js 6.0.0 and its fit addon (MIT, licences beside them), for Fire Open Code's terminal tabs. Vendored so a build
// needs no network; `scripts/fetch-xterm.mjs` reproduces and checks them.
const XTERM_JS: &str = include_str!("../ui/vendor/xterm.js");
const XTERM_CSS: &str = include_str!("../ui/vendor/xterm.css");
const XTERM_FIT_JS: &str = include_str!("../ui/vendor/addon-fit.js");
const OPENCODE_JS: &str = include_str!("../ui/opencode.js");

enum UserEvent {
    Ipc(String),
    /// A branch folder found or made off the window's thread (git can take minutes on a large repository).
    BranchReady { id: String, outcome: BranchOutcome },
    /// A branch folder removed off the window's thread: the chat it belonged to is closed now.
    BranchClosed { id: String, folder: String, chat: u32, result: Result<(), String> },
    /// Fire Open Code: what OpenCode wrote to its terminal, for the chat's tab.
    PtyOut { id: String, generation: u64, data: Vec<u8> },
    /// Fire Open Code: OpenCode's terminal program ended.
    PtyExit { id: String, generation: u64, code: u32 },
    /// Fire Open Code, OpenCode 2: the tab's own `opencode serve` answers (or never did), so its screen can start.
    OpenCodeServerUp { id: String, generation: u64, up: bool },
    Host(HostEvent),
    Toast { id: String, action: Option<String> },
    Tick,
    StartLater(String),
    /// Open a codebase as if its row were clicked: the one last open, at launch.
    Select(String),
    /// Keys arrived from the VS Code extension: who sent them, and their names.
    Shared { from: String, labels: Vec<String> },
    /// The startup script finished: what it left, or why it did not.
    ScriptDone(Result<environment::ScriptEnv, String>),
    /// `git status` counts for some codebases, worked out off the UI thread.
    Git(Vec<(String, Option<git::GitCounts>)>),
    /// A commit-and-push or pull finished: which codebase, whether it worked, and what to say.
    GitDone { id: String, ok: bool, text: String },
    /// The Rust helper read a monitor's SQLite or file source: for the check or drill-down `id`.
    MonitorFetched { id: String, result: Result<Value, String> },
    /// A monitoring notification, or one of its buttons, was clicked.
    MonitorToast { name: String, action: Option<String> },
    /// A message from a monitor's grid window.
    GridIpc { window: tao::window::WindowId, body: String },
    /// A branch folder for approved agentic work is ready (or failed): made off the window's thread (`agentic.rs`).
    AgenticBranch(Box<agentic::BranchDone>),
    AgenticInflight(Box<agentic::InflightDone>),
    /// The codebase folder fetched and, when safe, fast-forwarded for the agentic workspace.
    AgenticMaster(Box<(String, agentic::MasterSync)>),
    /// The acceptance tests engine: a view worked out, a run's progress (`acceptance_app.rs`).
    Acceptance(Box<acceptance_app::Event>),
    AcceptanceIpc { window: tao::window::WindowId, body: String },
    /// Fire Open Code: a message from a chat's Strategy window (close, or a question for OpenCode's box).
    StrategyIpc { window: tao::window::WindowId, body: String },
    /// Something worked out off the window's thread for the page (the repository's branches for the agentic settings).
    Page(Value),
}

/// Fire Open Code: one chat's Strategy window - its host's page, showing the chart alone.
struct StrategyWindow {
    key: String,
    window: Window,
    #[allow(dead_code)]
    webview: WebView,
}

/// One chat's acceptance tests, in a window of its own.
struct AcceptanceWindow {
    key: String,
    window: Window,
    webview: WebView,
}

/// One monitor's grid, in a window of its own.
struct GridWindow {
    name: String,
    window: Window,
    webview: WebView,
}

/// Where the startup script is. Agents asked to start while it runs wait for it, so none starts
/// without the environment the script exists to provide.
enum ScriptState {
    None,
    Running,
    Done(environment::ScriptEnv),
    Failed(String),
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Phase {
    Stopped,
    Starting,
    Running,
    Sleeping,
    Failed,
}

impl Phase {
    fn word(self) -> &'static str {
        match self {
            Phase::Stopped => "stopped",
            Phase::Starting => "starting",
            Phase::Running => "running",
            Phase::Sleeping => "sleeping",
            Phase::Failed => "failed",
        }
    }
}

struct Runtime {
    phase: Phase,
    /// What the agent itself is doing, as its page reports it: idle, busy or attention.
    agent: String,
    url: Option<String>,
    process: Option<HostProcess>,
    generation: u64,
    last_activity: Instant,
    error: Option<String>,
    memory: u64,
    /// Something happened here while it was not on screen.
    unread: bool,
    /// Started by Fire Code's schedule timer rather than by you: it goes back to sleep soon after the run.
    woke_for_schedule: bool,
    /// The schedule state this codebase was last woken for, and when: a host that does not arm or run it (a schedule
    /// with no folder in a shared settings file, one claimed elsewhere) leaves it the same, and the codebase is not
    /// woken for it again for half an hour - it was woken seconds after every sleep, and every codebase on that file with it.
    schedule_wake: Option<(Instant, Option<u64>)>,
    /// What the agent is waiting for you to do, while it waits: approval, form or question.
    waiting_for: Option<String>,
    /// Its last process stopped unexpectedly. The next start tells the host to carry on with the turn it was
    /// cut off in, rather than waiting for a message (asked for: "it waits for me to give a message to continue").
    crashed: bool,
    /// Its automatic restarts, when Settings asks for them (restart.rs).
    restarts: restart::AutoRestart,
    /// Fire Open Code: the token OpenCode's relay presents to this chat's host, and OpenCode's terminal.
    opencode_token: Option<String>,
    pty: Option<pty::Pty>,
    /// The terminal's size as the tab last reported it; a new terminal starts at it.
    pty_size: (i16, i16),
    /// The port OpenCode's own server listens on (`--port`), for handoff and plans over its API.
    opencode_port: Option<u16>,
    /// Which terminal start this is: output and the exit of a terminal since replaced are ignored.
    pty_serial: u64,
    /// OpenCode 2: the tab's private `opencode serve`, killed when the terminal is replaced or the chat stops.
    opencode_server: Option<std::process::Child>,
    /// OpenCode 2: how to start the screen once that server answers.
    opencode_pending: Option<opencode_app::PendingTui>,
    /// OpenCode 2: its server answers, and this is how its terminal screen is started when one is wanted.
    opencode_screen: Option<opencode_app::PendingTui>,
    /// OpenCode 2: the password of that server (Basic `opencode:<password>`), for its web page in the tab.
    opencode_password: Option<String>,
}

impl Runtime {
    fn new() -> Runtime {
        Runtime {
            phase: Phase::Stopped,
            agent: "idle".into(),
            url: None,
            process: None,
            generation: 0,
            last_activity: Instant::now(),
            error: None,
            memory: 0,
            unread: false,
            woke_for_schedule: false,
            schedule_wake: None,
            waiting_for: None,
            crashed: false,
            restarts: restart::AutoRestart::default(),
            opencode_token: None,
            pty: None,
            pty_size: (120, 32),
            opencode_port: None,
            pty_serial: 0,
            opencode_server: None,
            opencode_pending: None,
            opencode_screen: None,
            opencode_password: None,
        }
    }
}

struct App {
    paths: Paths,
    state: State,
    runtime: HashMap<String, Runtime>,
    active: Option<String>,
    focused: bool,
    proxy: EventLoopProxy<UserEvent>,
    icon_file: PathBuf,
    ticks: u64,
    /// The launch-time start has run. Once: a reloaded page must not restart anything.
    launched: bool,
    vault: Arc<vault::Vault>,
    /// A credentials file being imported: its text, then what it held once opened. Never sent to
    /// the page - only names are.
    import_text: Option<String>,
    import_items: Option<Vec<vault::Portable>>,
    /// Keys found for the JetBrains import, held here until confirmed; only names reach the page.
    jetbrains_keys: Option<Vec<(String, String, String)>>,
    /// A setup file being imported (setup.rs), held from its preview until the import is confirmed.
    setup_import: Option<setup::SetupFile>,
    /// The monitoring file chosen for import, until its parts are ticked and imported.
    monitoring_import_file: Option<monitoring::monitoring_share::MonitoringFile>,
    /// A problem with Fire Code's environment (a deleted credential) has been said; said again after a save.
    env_warned: bool,
    /// Fire Open Code: notices already shown, by codebase - a missing key is said once, not once per chat that starts.
    opencode_notices: std::collections::HashSet<String>,
    /// The next chat, already started and not shown (spare.rs).
    spare: spare::Spare,
    /// The window's MCP server keeper (keeper.rs), started with the first chat.
    mcp_keeper: Option<keeper::Keeper>,
    script: ScriptState,
    /// Chats waiting for the startup script before they start.
    waiting: Vec<String>,
    /// The host that works out, once at launch, what every chat needs when all codebases share one settings file.
    prepare: prepare::Preparer,
    /// What git says has changed in each codebase, for the sidebar.
    git: HashMap<String, git::GitCounts>,
    /// One refresh at a time: a slow repository must not pile up processes behind it.
    git_busy: Arc<std::sync::atomic::AtomicBool>,
    monitoring: monitoring::Monitoring,
    /// The theme or accent changed: the grid windows follow it.
    appearance_changed: bool,
    /// One codebase's agent asking another's (`agents.rs`).
    agents: agents::Agents,
    /// The agentic workspace: the Jira queue each codebase works from (`agentic.rs`).
    agentic: agentic::Agentic,
    /// Acceptance tests per chat: windows, runs and cached results (`acceptance_app.rs`).
    acceptance: acceptance_app::Engine,
    /// Fire Open Code: Strategy windows a chat's host asked for - the chat and the one-time link to open.
    strategy_open: Vec<(String, String)>,
}

/// One codebase from a setup file being imported, as the import dialog chose it.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SetupChoice {
    index: usize,
    /// The folder on this computer; the one in the file when absent.
    #[serde(default)]
    path: Option<String>,
    /// A JupyterHub codebase's token: a saved credential's id, or a pasted token saved as one.
    #[serde(default)]
    credential: Option<String>,
    #[serde(default)]
    token: Option<String>,
    /// Use the Light Code settings from the file (otherwise the codebase starts with its own, empty).
    #[serde(default)]
    settings: bool,
}

#[derive(Deserialize)]
#[serde(tag = "cmd", rename_all = "camelCase")]
enum Command {
    Ready,
    /// Fire Open Code: keys typed in a chat's terminal tab, its new size, or a request to start OpenCode again.
    PtyInput { id: String, data: String },
    PtyResize { id: String, cols: i16, rows: i16 },
    PtyRestart { id: String },
    /// Fire Open Code, OpenCode 2: the tab shows the terminal, so its screen is wanted now.
    PtyOpen { id: String },
    /// Show OpenCode 2's own web page in the tab (served by the tab's private server), in place of the terminal.
    OpenCodeWeb { id: String },
    /// Fire Open Code: add these of Fire Code's codebases (by Fire Code's ids), sharing their settings and folders.
    ImportFireCode { ids: Vec<String> },
    /// Fire Open Code: bring Fire Code's chat tabs (by name) into a codebase taken from it.
    TakeFireCodeChats { id: String },
    PickFolder,
    PickConfig,
    Sources,
    Add { path: String, name: String, mode: ConfigMode, source: Option<String> },
    /// A codebase that is folders on a JupyterHub server.
    AddHub { name: String, hub: hub::HubInput, mode: ConfigMode, source: Option<String> },
    UpdateHub { id: String, hub: hub::HubInput },
    Remove { id: String },
    Select { id: String },
    Start { id: String },
    Sleep { id: String },
    Restart { id: String },
    /// `reason`, when waiting: approval, form or question.
    AgentState { id: String, state: String, finished: bool, #[serde(default)] reason: Option<String> },
    Settings { patch: Value },
    KeepAwake { id: String, on: bool },
    Rename { id: String, name: String },
    Reorder { ids: Vec<String> },
    ChangeConfig { id: String, mode: ConfigMode, source: Option<String> },
    /// One settings file for every codebase (`prepare.rs`); None switches it off. `again`: run the preparer once more.
    GlobalConfig { #[serde(default)] file: Option<String>, #[serde(default)] again: bool },
    OpenVsCode { id: String },
    /// The chat's or codebase's folder in VS Code, IntelliJ IDEA or PyCharm (`editors.rs`).
    OpenInEditor { id: String, editor: String },
    OpenExplorer { id: String },
    /// The codebase's own buttons: commit everything with this message and push; or pull.
    GitCommitPush { id: String, message: String },
    GitPull { id: String },
    OpenLog { id: String },
    /// The chat's acceptance tests window.
    Acceptance { id: String },
    /// The chat's acceptance tests looked at without a window, for the tab bar's pill.
    AcceptanceSummary { id: String },
    OpenDataFolder,
    ExportSource,
    OpenExternal { url: String },
    /// The icon drawn in the chosen accent: raw RGBA for the window, a PNG for notifications.
    SetIcon { size: u32, rgba: String, png: String },
    /// A codebase's own accent, or None to follow Fire Code's again.
    ProjectAccent { id: String, accent: Option<String> },
    Credentials,
    /// Values travel page -> Rust only, and an empty one means "keep what is stored".
    SaveCredential { id: Option<String>, label: String, kind: String, note: Option<String>, values: BTreeMap<String, String> },
    DeleteCredential { id: String },
    ExportCredentials { ids: Vec<String>, passphrase: String },
    /// Choose a credentials file; its contents are only read once the passphrase arrives.
    ChooseCredentialImport,
    OpenCredentialImport { passphrase: String },
    ImportCredentials { indexes: Vec<usize> },
    /// Keys the IntelliJ / PyCharm plugin's Node host keeps: listed by name, imported on confirm.
    ScanJetBrains,
    /// Settings → Setup: the codebases and their open chats, to a file for another computer (setup.rs).
    ExportSetup { #[serde(default)] settings: bool },
    ChooseSetupImport,
    /// Monitoring settings → Export: what was ticked, to a file (monitoring_share.rs).
    ExportMonitoring {
        #[serde(default)]
        settings: bool,
        #[serde(default)]
        feeds: Vec<String>,
        #[serde(default)]
        groups: Vec<String>,
        #[serde(default)]
        monitors: Vec<String>,
    },
    /// Monitoring settings → Import: choose the file; its parts are offered with a tick each.
    ChooseMonitoringImport,
    /// The ticked parts of the file chosen last.
    ImportMonitoring {
        #[serde(default)]
        settings: bool,
        #[serde(default)]
        feeds: Vec<String>,
        #[serde(default)]
        groups: Vec<String>,
        #[serde(default)]
        monitors: Vec<String>,
        #[serde(default)]
        store_id: Option<String>,
    },
    PickSetupFolder { index: usize },
    ImportSetup { items: Vec<SetupChoice> },
    ImportJetBrains { indexes: Vec<usize> },
    /// Fire Code's environment, validated as a whole: PATH folders and variables.
    #[serde(rename_all = "camelCase")]
    SaveEnvironment { path_prefix: Vec<String>, env: Vec<environment::EnvVar>, #[serde(default)] startup_script: Option<String> },
    /// A report in Fire Code's Markdown viewer: from a link inside another report, or the list.
    OpenReport { path: String },
    /// Every report a codebase's chats have written, newest first.
    Reports { id: String },
    /// The report in the app Windows associates with it, or selected in File Explorer.
    OpenReportExternally { path: String },
    RevealReport { path: String },
    /// Run the startup script again now, after editing it.
    RunScript,
    /// Choose the startup script file.
    PickScript,
    /// Which of these folders exist, for the page to mark the missing ones.
    #[serde(rename_all = "camelCase")]
    CheckFolders { path_prefix: Vec<String> },
    /// Choose a folder for a PATH entry; the answer names the row it was for.
    PickEnvFolder { index: usize },
    /// Fire Open Code: which OpenCode runs, its version, and where it was found (Settings > OpenCode).
    OpenCodeProgram,
    /// Fire Open Code: choose the OpenCode program with a file dialog (a program, or npm's launcher).
    PickOpenCodeProgram,
    /// Fire Open Code: use this OpenCode (a program, npm's launcher or its folder), or none to find it again.
    SaveOpenCodeProgram { path: Option<String> },
    /// Every running agent stopped and started again, to take a new environment.
    RestartAll,
    /// Another chat on a codebase: its own agent, same folder, settings and keys. Blank, or an
    /// archived chat (`archived`, its number) brought back with its history.
    NewChat { id: String, #[serde(default)] archived: Option<u32> },
    /// Close an extra chat: its agent stops. `archive` keeps it (history in its folder, offered by
    /// New chat); false deletes its folder. Absent means archive - the choice that loses nothing.
    CloseChat { id: String, #[serde(default)] archive: Option<bool> },
    /// Delete an archived chat and its folder for good.
    DeleteArchivedChat { id: String, chat: u32 },
    RenameChat { id: String, name: String },
    /// The branches of a codebase, for "New chat on a branch": local, remote, and those open in folders.
    ListBranches { id: String },
    /// A chat on a branch, in its own folder (a git worktree beside the repository): an existing branch,
    /// a remote one, or - with `from` - a new branch made from `from`. A branch already open in a folder
    /// is opened there instead (git allows one folder per branch).
    NewBranchChat { id: String, branch: String, #[serde(default)] from: Option<String> },
    /// What closing a branch chat's folder would lose: uncommitted files, commits not pushed.
    CheckBranch { id: String },
    /// Close a branch chat: its agent stops, its folder is removed (never the branch), and the chat is
    /// deleted. `force` removes a folder with uncommitted changes, after the page showed them.
    CloseBranch { id: String, #[serde(default)] force: bool },
    /// A Save button in a chat page (a diagram's SVG or PNG): a download link does nothing in this
    /// window, so Fire Code asks where with a Windows Save dialog and writes the bytes (base64) there.
    #[serde(rename_all = "camelCase")]
    SaveFile { id: String, request_id: String, name: String, data: String },
    /// A Browse button in a chat page: the Node host has no dialog of its own, so Fire Code opens one.
    PickPath { id: String, purpose: String, kind: String, #[serde(default)] extensions: Vec<String> },
    /// The codebase instructions every chat on it is told: read for the dialog, and saved from it.
    Instructions { id: String },
    SaveInstructions { id: String, text: String },
    /// The dashboard: one monitoring operation (`monitoring::monitor_op`), answered as `monitorReply`.
    Monitor { op: String, #[serde(default)] args: Value },
    /// The agentic workspace's settings and board (`agentic.rs`).
    Agentic { id: String, op: String, #[serde(default)] args: Value },
}

/// The 3-second timer everything periodic hangs off - monitoring's scheduler among it. Started once; started
/// again by the dashboard's Start when it has stopped ticking (`monitoring` `schedulerStart`).
pub(crate) fn spawn_ticker(proxy: EventLoopProxy<UserEvent>) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(3));
        if proxy.send_event(UserEvent::Tick).is_err() {
            break;
        }
    });
}

/// Windows' "has stopped working" box for a crashed child (reported as python.exe crash notifications) is turned
/// off for everything Fire Code starts - the error mode is inherited down to each host's Python and tools. With the
/// box, a crashed worker stays alive until somebody dismisses it, and the agent waits out its timeout; without it the
/// crash ends the process at once, and the host reports the crash code and Python's own stack (PYTHONFAULTHANDLER).
fn quiet_crash_dialogs() {
    #[cfg(windows)]
    {
        #[link(name = "kernel32")]
        extern "system" {
            fn SetErrorMode(mode: u32) -> u32;
        }
        const SEM_FAILCRITICALERRORS: u32 = 0x0001;
        const SEM_NOGPFAULTERRORBOX: u32 = 0x0002;
        // SAFETY: a process-wide flag with no pointers; called once, before any child exists.
        unsafe {
            SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX);
        }
    }
}

/// Where a new branch chat works, once git has answered.
enum BranchOutcome {
    /// The branch is the codebase's own checkout: its first chat is shown.
    Main,
    /// The branch already has a folder.
    Open { path: String, branch: String },
    /// A folder was made for it; `setup_error` if its one-time setup could not be marked.
    Made { path: String, branch: String, setup_error: Option<String> },
    Failed(String),
}

/// What the window is doing, in words, for the freeze log (freeze.rs). A request from the page names its type.
fn event_label(event: &Event<UserEvent>) -> String {
    match event {
        Event::UserEvent(user) => match user {
            UserEvent::Ipc(body) => {
                let kind = body.split("\"type\"").nth(1).and_then(|rest| rest.split('"').nth(1)).unwrap_or("?");
                format!("handling a click or request from the window ({kind})")
            }
            UserEvent::Tick => "running the 3-second timer".into(),
            UserEvent::Host(_) => "reading what an agent process printed".into(),
            UserEvent::PtyOut { .. } => "showing terminal output".into(),
            UserEvent::Git(_) | UserEvent::GitDone { .. } => "showing git results".into(),
            UserEvent::Page(_) => "sending a message to the window".into(),
            UserEvent::GridIpc { .. } | UserEvent::MonitorFetched { .. } => "handling a monitoring window request".into(),
            UserEvent::AcceptanceIpc { .. } | UserEvent::Acceptance(_) => "handling the acceptance tests window".into(),
            UserEvent::StrategyIpc { .. } => "handling the Strategy window".into(),
            UserEvent::StartLater(_) => "starting a codebase".into(),
            _ => "handling an internal event".into(),
        },
        Event::WindowEvent { .. } => "handling a window event (resize, focus, close)".into(),
        _ => "drawing or waiting".into(),
    }
}

fn main() {
    quiet_crash_dialogs();
    // `fire-opencode --cli` asks how a chat of a folder's codebase is started, and exits (cli.rs). Before the
    // single-instance check: it must answer while the window is open.
    let args: Vec<String> = std::env::args().collect();
    if let Some(at) = args.iter().position(|a| a == "--cli-spec") {
        std::process::exit(cli::print_spec(args.get(at + 1).map(String::as_str).unwrap_or("")));
    }
    let paths = Paths::new();
    if system::hand_over_to_running_instance(&paths.root) {
        return;
    }
    let _ = std::fs::create_dir_all(&paths.root);
    system::record_helper(&paths.root);
    // Tool approvals are one list per Windows user now, shared with the VS Code extension; bring in what
    // Fire Code approved before (its old list stays, unread, for anybody going back a version).
    system::merge_approvals(&paths.root.join("approved-tools.json"), &system::shared_approvals_file());
    let mut state = State::load(&paths);
    edition::set_opencode_program(state.settings.opencode_program.as_ref().map(std::path::PathBuf::from));
    // Codebases an earlier version added together could share one id; each gets its own back, saved below.
    let mut moved = state::separate_shared_ids(&mut state.projects);
    for old in paths.previous_roots() {
        moved |= state.rebase(&old, &paths.root);
    }
    // Hub copies made by 0.8.0 sat inside the data folder, where the file tools may not look.
    for project in state.projects.iter_mut().filter(|p| p.hub.is_some()) {
        let old = std::path::PathBuf::from(&project.path);
        if old.starts_with(paths.root.join("hub")) {
            let new = paths.hub_copy(&project.id);
            let _ = std::fs::create_dir_all(new.parent().unwrap_or(&new));
            if !new.exists() && std::fs::rename(&old, &new).is_ok() || new.exists() {
                project.path = new.to_string_lossy().to_string();
                moved = true;
            }
        }
    }
    if moved {
        state.save(&paths);
    }
    let vault = Arc::new(vault::Vault::open(&paths.vault_paths()).unwrap_or_else(|e| system::fatal(&e)));

    let icon_file = paths.root.join("icon.png");
    let _ = std::fs::write(&icon_file, icon_png());
    system::register_app_identity(&icon_file);

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();
    // What freezes the window, written down when it happens (freeze.rs); the page is told once it answers again.
    {
        let proxy = proxy.clone();
        freeze::spawn(paths.root.join("freezes"), move |text| {
            let _ = proxy.send_event(UserEvent::Page(json!({ "type": "notice", "level": "warning", "text": text })));
        });
    }

    let mut builder = WindowBuilder::new()
        .with_title(edition::name())
        .with_min_inner_size(LogicalSize::new(720.0, 480.0))
        .with_transparent(true)
        .with_visible(false);
    if let Ok(icon) = Icon::from_resource(1, None) {
        builder = builder.with_window_icon(Some(icon));
    }
    // Saved bounds are used only while they still land on a connected monitor: a laptop undocked
    // from the screen Fire Code was last on must not open a window nobody can see.
    let monitors: Vec<_> = event_loop.available_monitors().collect();
    let on_screen = |b: &state::WindowBounds| {
        monitors.iter().any(|m| {
            let (p, s) = (m.position(), m.size());
            b.x + 80 >= p.x && b.y >= p.y - 8 && b.x + 80 < p.x + s.width as i32 && b.y + 40 < p.y + s.height as i32
        })
    };
    match state.settings.window.clone().filter(|b| on_screen(b)) {
        Some(bounds) => {
            builder = builder
                .with_inner_size(PhysicalSize::new(bounds.width.max(720), bounds.height.max(480)))
                .with_position(PhysicalPosition::new(bounds.x, bounds.y))
                .with_maximized(bounds.maximized);
        }
        None => {
            // First launch: most of the primary monitor, centred. Measured in physical pixels so
            // display scaling cannot make it larger than the screen, which a fixed logical size
            // did at 200%, putting the bottom of the window under the taskbar.
            if let Some(monitor) = event_loop.primary_monitor() {
                let (p, s) = (monitor.position(), monitor.size());
                let (w, h) = ((s.width as f64 * 0.8) as u32, (s.height as f64 * 0.8) as u32);
                builder = builder
                    .with_inner_size(PhysicalSize::new(w, h))
                    .with_position(PhysicalPosition::new(p.x + (s.width - w) as i32 / 2, p.y + (s.height - h) as i32 / 2 - 16));
            } else {
                builder = builder.with_inner_size(LogicalSize::new(1280.0, 800.0));
            }
        }
    }
    let window = builder.build(&event_loop).unwrap_or_else(|e| system::fatal(&format!("Could not create the window: {e}")));
    apply_theme(&window, &state.settings.theme);

    let mut web_context = WebContext::new(Some(paths.webview_dir()));
    let ipc_proxy = proxy.clone();
    let webview = WebViewBuilder::new_with_web_context(&mut web_context)
        .with_url("sun://localhost/index.html")
        .with_transparent(true)
        .with_devtools(cfg!(debug_assertions))
        // Reload and friends would rebuild every chat frame; nothing in Fire Code needs them.
        .with_browser_accelerator_keys(false)
        // Every page here comes from this machine, so a cache saves almost nothing, and WebView2's
        // grows into the hundreds of megabytes in the data folder. Capped at 32 MB. Setting these
        // replaces wry's defaults, which are repeated first.
        .with_additional_browser_args(BROWSER_ARGS)
        .with_default_context_menus(cfg!(debug_assertions))
        // Fire Open Code: OpenCode's web page in a tab follows the window's mode and accent. Runs in sub frames too, and
        // does nothing outside a frame opencode.js named for it (ui/opencode-web-theme.js).
        .with_initialization_script_for_main_only(if edition::open_code() { OPENCODE_WEB_THEME } else { "" }, false)
        .with_custom_protocol("sun".into(), |_id, request| serve(request))
        .with_ipc_handler(move |request: Request<String>| {
            let _ = ipc_proxy.send_event(UserEvent::Ipc(request.body().clone()));
        })
        // The shell itself never navigates away. Links a chat opens in a new window go to the browser.
        .with_navigation_handler(|url| url.starts_with(SHELL_ORIGIN) || url.starts_with("sun:") || url == "about:blank")
        // The microphone, for the speech-to-text button in a chat (asked for). This window loads only Fire Code's own
        // pages and the chats' own hosts on this machine - links go to the browser - and a chat asks for it only when the
        // person presses the button. Allowed here so WebView2 does not ask again each time a host's port changes.
        // Everything else keeps WebView2's own handling.
        .with_permission_handler(|kind| match kind {
            PermissionKind::Microphone => PermissionResponse::Allow,
            _ => PermissionResponse::Default,
        })
        .with_new_window_req_handler(|url, _features| {
            // A link in a chat: the default browser, or the mail app for mailto (both schemes the chat allows).
            if url.starts_with("https://") || url.starts_with("http://") || url.starts_with("mailto:") {
                system::open_with_default_app(&url);
            }
            NewWindowResponse::Deny
        })
        .build(&window)
        .unwrap_or_else(|e| {
            system::fatal(&format!(
                "Fire Code needs the Microsoft Edge WebView2 Runtime, which comes with Windows 11 and is \
                 installed with Edge on Windows 10. It could not be started ({e}).\n\nInstall it from Microsoft \
                 (search for \"WebView2 Runtime\"), or ask IT to, then start Fire Code again."
            ))
        });

    state.projects.retain(|p| !p.id.is_empty());
    let monitoring_root = paths.root.join("monitoring");

    let mut app = App {
        paths,
        state,
        runtime: HashMap::new(),
        active: None,
        focused: true,
        proxy: proxy.clone(),
        icon_file,
        ticks: 0,
        launched: false,
        vault: vault.clone(),
        import_text: None,
        import_items: None,
        jetbrains_keys: None,
        setup_import: None,
        monitoring_import_file: None,
        env_warned: false,
        opencode_notices: std::collections::HashSet::new(),
        spare: spare::Spare::default(),
        mcp_keeper: None,
        script: ScriptState::None,
        waiting: Vec::new(),
        prepare: prepare::Preparer::default(),
        git: HashMap::new(),
        git_busy: Arc::new(std::sync::atomic::AtomicBool::new(false)),
        monitoring: monitoring::Monitoring::new(monitoring_root),
        appearance_changed: false,
        agents: agents::Agents::default(),
        agentic: agentic::Agentic::default(),
        acceptance: acceptance_app::Engine::default(),
        strategy_open: Vec::new(),
    };
    // Before anything can start, so the first agent already has what the script sets.
    app.update_report_roots();
    // Debug builds only: a window named here opens at start (`feed:<name>` for an alert feed's), so a check can look at
    // it in a real WebView2 without clicking. Never in a release build.
    #[cfg(debug_assertions)]
    if let Some(name) = std::env::var_os("FIRE_CODE_OPEN_WINDOW").and_then(|v| v.into_string().ok()) {
        app.monitoring.grid_open.push(name);
    }
    app.run_startup_script();

    // Keys from the VS Code extension, over a pipe only this Windows user can open.
    {
        let vault = vault.clone();
        let proxy = proxy.clone();
        share::serve(
            move |entries| vault.import(entries),
            move |from, labels| {
                let _ = proxy.send_event(UserEvent::Shared { from, labels });
            },
        );
    }

    // Memory, status and the sleep check run on a timer rather than per event, so a busy agent
    // streaming hundreds of chunks never costs the window anything.
    spawn_ticker(proxy.clone());

    let mut shown = false;
    let mut grids: Vec<GridWindow> = Vec::new();
    let mut accs: Vec<AcceptanceWindow> = Vec::new();
    let mut strategies: Vec<StrategyWindow> = Vec::new();
    let main_id = window.id();
    event_loop.run(move |event, target, control_flow| {
        *control_flow = ControlFlow::Wait;
        let _busy = freeze::Busy::begin(event_label(&event));
        match event {
            Event::UserEvent(UserEvent::MonitorFetched { id, result }) => app.answered(&id, result, &webview),
            Event::UserEvent(UserEvent::MonitorToast { name, action }) => {
                window.set_minimized(false);
                window.set_visible(true);
                window.set_focus();
                app.monitor_toast(&name, action.as_deref(), &webview);
            }
            Event::UserEvent(UserEvent::GridIpc { window: from, body }) => {
                if let Some(at) = grids.iter().position(|g| g.window.id() == from) {
                    let name = grids[at].name.clone();
                    if body.contains("\"cmd\":\"close\"") {
                        grids.remove(at);
                    } else if let Some(answer) = monitoring::grid_command(&mut app, &name, &body, &webview) {
                        send(&grids[at].webview, answer);
                    }
                }
            }
            Event::UserEvent(UserEvent::AcceptanceIpc { window: from, body }) => {
                if let Some(at) = accs.iter().position(|a| a.window.id() == from) {
                    let key = accs[at].key.clone();
                    if body.contains("\"cmd\":\"close\"") {
                        accs.remove(at);
                        app.acceptance_closed(&key);
                    } else if body.contains("\"cmd\":\"browsePython\"") {
                        // A Windows dialog over that window; only what the user chose goes back.
                        let mut dialog = rfd::FileDialog::new().set_parent(&accs[at].window).set_title("Choose the Python to run behave with").add_filter("Python", &["exe"]);
                        if let Some(project) = app.state.project(&key) {
                            if Path::new(&project.path).is_dir() {
                                dialog = dialog.set_directory(&project.path);
                            }
                        }
                        if let Some(path) = dialog.pick_file() {
                            send(&accs[at].webview, json!({ "type": "pythonPicked", "path": path.to_string_lossy() }));
                        }
                    } else if let Some(answer) = app.acceptance_command(&key, &body) {
                        send(&accs[at].webview, answer);
                    }
                }
            }
            Event::UserEvent(UserEvent::StrategyIpc { window: from, body }) => {
                if let Some(at) = strategies.iter().position(|w| w.window.id() == from) {
                    if body == "close" {
                        strategies.remove(at);
                    } else if let Some(text) = serde_json::from_str::<Value>(&body).ok().and_then(|v| v.get("ask").and_then(Value::as_str).map(str::to_string)) {
                        // "Ask the agent why": into this chat's OpenCode box, for the person to send.
                        let key = strategies[at].key.clone();
                        window.set_minimized(false);
                        window.set_focus();
                        send(&webview, json!({ "type": "opencodePrefill", "id": key, "text": text.chars().take(20_000).collect::<String>() }));
                    }
                }
            }
            Event::UserEvent(UserEvent::Acceptance(event)) => app.acceptance_event(*event, &webview),
            Event::WindowEvent { window_id, event: WindowEvent::CloseRequested, .. } if accs.iter().any(|a| a.window.id() == window_id) => {
                if let Some(at) = accs.iter().position(|a| a.window.id() == window_id) {
                    let gone = accs.remove(at);
                    app.acceptance_closed(&gone.key);
                }
            }
            Event::WindowEvent { window_id, event: WindowEvent::Focused(focused), .. } if accs.iter().any(|a| a.window.id() == window_id) => {
                let key = accs.iter().find(|a| a.window.id() == window_id).map(|a| a.key.clone());
                if focused {
                    app.acceptance.focused = key;
                } else if app.acceptance.focused == key {
                    app.acceptance.focused = None;
                }
            }
            Event::WindowEvent { window_id, event, .. } if window_id != main_id => {
                if let WindowEvent::CloseRequested = event {
                    grids.retain(|g| g.window.id() != window_id);
                    strategies.retain(|w| w.window.id() != window_id);
                }
            }
            Event::NewEvents(StartCause::Init) => {}
            Event::UserEvent(UserEvent::Ipc(body)) => {
                if !shown {
                    // Shown once the page has painted, so it never flashes white first.
                    window.set_visible(true);
                    shown = true;
                }
                app.handle_ipc(&body, &window, &webview);
            }
            Event::UserEvent(UserEvent::Host(event)) => app.handle_host(event, &webview),
            Event::UserEvent(UserEvent::PtyOut { id, generation, data }) => app.pty_output(&id, generation, &data, &webview),
            Event::UserEvent(UserEvent::PtyExit { id, generation, code }) => app.pty_exited(&id, generation, code, &webview),
            Event::UserEvent(UserEvent::OpenCodeServerUp { id, generation, up }) => app.opencode_server_up(&id, generation, up, &webview),
            Event::UserEvent(UserEvent::Toast { id, action }) => {
                window.set_minimized(false);
                window.set_visible(true);
                window.set_focus();
                app.select(&id, &webview);
                send(&webview, json!({ "type": "select", "id": id }));
                // Over the chat it came from, so closing the report leaves you where the work is.
                if let Some(path) = action.as_deref().and_then(|a| a.strip_prefix("report:")) {
                    app.show_report(path, &webview);
                }
            }
            Event::UserEvent(UserEvent::Tick) => app.tick(&window, &webview),
            Event::UserEvent(UserEvent::BranchReady { id, outcome }) => app.branch_ready(&id, outcome, &webview),
            Event::UserEvent(UserEvent::BranchClosed { id, folder, chat, result }) => app.branch_closed(&id, &folder, chat, result, &webview),
            Event::UserEvent(UserEvent::AgenticBranch(done)) => app.agentic_branch_done(*done, &webview),
            Event::UserEvent(UserEvent::AgenticInflight(done)) => app.agentic_inflight_done(*done, &webview),
            Event::UserEvent(UserEvent::AgenticMaster(done)) => {
                let (project, sync) = *done;
                app.agentic_master_done(project, sync, &webview);
            }
            Event::UserEvent(UserEvent::Page(message)) => send(&webview, message),
            Event::UserEvent(UserEvent::Shared { from, labels }) => {
                let text = if labels.is_empty() {
                    format!("{from} sent no keys - nothing it holds was set.")
                } else {
                    format!("{from} shared {} key(s): {}. Every codebase can use them now.", labels.len(), labels.join(", "))
                };
                send(&webview, json!({ "type": "notice", "level": "info", "text": text }));
                app.push_credentials(&webview);
            }
            Event::UserEvent(UserEvent::Select(id)) => {
                app.select(&id, &webview);
                send(&webview, json!({ "type": "select", "id": id }));
            }
            Event::UserEvent(UserEvent::ScriptDone(result)) => app.script_done(result, &webview),
            Event::UserEvent(UserEvent::GitDone { id, ok, text }) => {
                let name = app.state.project(&id).map(|p| p.name.clone()).unwrap_or_default();
                send(&webview, json!({ "type": "gitDone", "id": id, "ok": ok, "text": format!("{name}: {text}") }));
                app.refresh_git(Some(id));
            }
            Event::UserEvent(UserEvent::Git(results)) => {
                for (id, counts) in results {
                    match counts {
                        Some(c) => {
                            app.git.insert(id, c);
                        }
                        None => {
                            app.git.remove(&id);
                        }
                    }
                }
                send(&webview, app.git_message());
            }
            Event::UserEvent(UserEvent::StartLater(id)) => {
                if app.runtime.get(&id).map(|r| r.phase == Phase::Stopped).unwrap_or(true) {
                    app.start(&id, &webview);
                }
            }
            Event::WindowEvent { event, .. } => match event {
                WindowEvent::CloseRequested => {
                    app.remember_window(&window);
                    app.state.save(&app.paths);
                    // Dropping each host ends its job, and with it every process it started.
                    app.runtime.clear();
                    app.monitoring.executor = None;
                    grids.clear();
                    accs.clear();
                    *control_flow = ControlFlow::Exit;
                }
                WindowEvent::Focused(focused) => app.focused = focused,
                WindowEvent::Resized(_) | WindowEvent::Moved(_) => app.remember_window(&window),
                _ => {}
            },
            _ => {}
        }

        // What monitoring asked for while handling that: grid windows to open, messages for open ones,
        // the dashboard brought on screen, the taskbar flashed.
        for name in std::mem::take(&mut app.monitoring.grid_open) {
            if let Some(open) = grids.iter().find(|g| g.name == name) {
                // Already open: a sheet asked for reaches it as a message, not when it is next ready.
                app.monitoring.open_sheet.remove(&name);
                open.window.set_minimized(false);
                open.window.set_focus();
                continue;
            }
            match open_grid(target, &mut web_context, &proxy, &app, &name) {
                Ok(grid) => grids.push(grid),
                Err(text) => send(&webview, json!({ "type": "notice", "level": "error", "text": text })),
            }
        }
        for key in std::mem::take(&mut app.acceptance.open) {
            if let Some(open) = accs.iter().find(|a| a.key == key) {
                open.window.set_minimized(false);
                open.window.set_focus();
                continue;
            }
            match open_acceptance_window(target, &mut web_context, &proxy, &app, &key) {
                Ok(win) => accs.push(win),
                Err(text) => send(&webview, json!({ "type": "notice", "level": "error", "text": text })),
            }
        }
        for (key, link) in std::mem::take(&mut app.strategy_open) {
            if let Some(open) = strategies.iter().find(|w| w.key == key) {
                open.window.set_minimized(false);
                open.window.set_focus();
                continue;
            }
            match open_strategy_window(target, &mut web_context, &proxy, &app, &key, &link) {
                Ok(win) => strategies.push(win),
                Err(text) => send(&webview, json!({ "type": "notice", "level": "error", "text": text })),
            }
        }
        for (key, message) in std::mem::take(&mut app.acceptance.out) {
            for acc in accs.iter().filter(|a| a.key == key) {
                send(&acc.webview, message.clone());
            }
        }
        for message in std::mem::take(&mut app.monitoring.shell_out_quiet) {
            send(&webview, message);
        }
        for message in std::mem::take(&mut app.monitoring.shell_out) {
            window.set_minimized(false);
            window.set_focus();
            send(&webview, message);
        }
        for (name, message) in std::mem::take(&mut app.monitoring.grid_out) {
            for grid in grids.iter().filter(|g| g.name == name) {
                send(&grid.webview, message.clone());
            }
        }
        if std::mem::take(&mut app.appearance_changed) {
            for acc in &accs {
                apply_theme(&acc.window, &app.state.settings.theme);
                send(&acc.webview, json!({ "type": "appearance", "theme": app.state.settings.theme, "accent": app.state.settings.accent }));
            }
            for strategy in &strategies {
                apply_theme(&strategy.window, &app.state.settings.theme);
            }
            for grid in &grids {
                apply_theme(&grid.window, &app.state.settings.theme);
                send(&grid.webview, json!({ "type": "appearance", "theme": app.state.settings.theme, "accent": app.state.settings.accent }));
            }
        }
        if std::mem::take(&mut app.monitoring.show_dashboard) {
            window.set_minimized(false);
            window.set_visible(true);
            send(&webview, json!({ "type": "showMonitoring" }));
        }
        if std::mem::take(&mut app.monitoring.flash) {
            window.request_user_attention(Some(tao::window::UserAttentionType::Critical));
        }
    });
}

/// A monitor's grid, in its own Fire Code window: the same `sun://` pages, theme and accent as the shell.
fn open_grid(
    target: &tao::event_loop::EventLoopWindowTarget<UserEvent>,
    web_context: &mut WebContext,
    proxy: &EventLoopProxy<UserEvent>,
    app: &App,
    name: &str,
) -> Result<GridWindow, String> {
    // A feed's window shows its alerts (`alerts.html`); a monitor's, its grid.
    let feed = name.strip_prefix(monitoring::alerts_app::FEED_PREFIX);
    let title = match feed {
        Some(feed) => app.monitoring.feeds.file.feeds.iter().find(|f| f.name == feed).map(|f| f.shown_title()).unwrap_or_else(|| feed.to_string()),
        None => app.monitoring.found.iter().find(|f| f.name == name).map(|f| f.title()).unwrap_or_else(|| name.to_string()),
    };
    let mut builder = WindowBuilder::new()
        .with_title(format!("{title} — Fire Code monitoring"))
        .with_min_inner_size(LogicalSize::new(560.0, 360.0))
        .with_inner_size(LogicalSize::new(1180.0, 720.0));
    if let Ok(icon) = Icon::from_resource(1, None) {
        builder = builder.with_window_icon(Some(icon));
    }
    let window = builder.build(target).map_err(|e| format!("Could not open the monitor's window: {e}"))?;
    apply_theme(&window, &app.state.settings.theme);
    let (from, proxy) = (window.id(), proxy.clone());
    let encoded: String = feed.unwrap_or(name).bytes().map(|b| if b.is_ascii_alphanumeric() || b == b'-' || b == b'_' { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    let page = if feed.is_some() { format!("sun://localhost/alerts.html?f={encoded}") } else { format!("sun://localhost/monitor.html?m={encoded}") };
    let webview = WebViewBuilder::new_with_web_context(web_context)
        .with_url(page)
        .with_additional_browser_args(BROWSER_ARGS)
        .with_devtools(cfg!(debug_assertions))
        .with_browser_accelerator_keys(false)
        .with_default_context_menus(cfg!(debug_assertions))
        .with_custom_protocol("sun".into(), |_id, request| serve(request))
        .with_ipc_handler(move |request: Request<String>| {
            let _ = proxy.send_event(UserEvent::GridIpc { window: from, body: request.body().clone() });
        })
        .with_navigation_handler(|url| url.starts_with(SHELL_ORIGIN) || url.starts_with("sun:") || url == "about:blank")
        .with_new_window_req_handler(|_url, _features| NewWindowResponse::Deny)
        .build(&window)
        .map_err(|e| format!("Could not show the monitor's window: {e}"))?;
    Ok(GridWindow { name: name.to_string(), window, webview })
}

/// The origin of a chat host's address (`http://127.0.0.1:port`), or None for anything else.
pub(crate) fn loopback_origin(url: &str) -> Option<&str> {
    let rest = url.strip_prefix("http://127.0.0.1:")?;
    let end = rest.find(|c: char| !c.is_ascii_digit()).unwrap_or(rest.len());
    if end == 0 {
        return None;
    }
    Some(&url[..("http://127.0.0.1:".len() + end)])
}

/// The Strategy window's address: the host's one-time link, with the window's mode, accent and palette in its query.
fn strategy_window_url(link: &str, scheme: &str, accent: &str) -> Option<String> {
    let origin = loopback_origin(link)?;
    let (before, fragment) = link.split_once('#')?;
    if !before[origin.len()..].starts_with("/?view=strategy") || !fragment.starts_with("t=") {
        return None;
    }
    let mut url = before.to_string();
    if scheme == "light" || scheme == "dark" {
        url.push_str(&format!("&scheme={scheme}"));
    }
    if accent.len() == 7 && accent.starts_with('#') && accent[1..].chars().all(|c| c.is_ascii_hexdigit()) {
        url.push_str(&format!("&accent=%23{}", &accent[1..]));
    }
    if edition::open_code() {
        url.push_str("&palette=opencode");
    }
    Some(format!("{url}#{fragment}"))
}

/// Fire Open Code: a chat's Strategy window - its own host's page showing the chart alone, on the chat's session.
fn open_strategy_window(
    target: &tao::event_loop::EventLoopWindowTarget<UserEvent>,
    web_context: &mut WebContext,
    proxy: &EventLoopProxy<UserEvent>,
    app: &App,
    key: &str,
    link: &str,
) -> Result<StrategyWindow, String> {
    let accent = app.state.project(key).and_then(|p| p.accent.clone()).unwrap_or_else(|| app.state.settings.accent.clone());
    let url = strategy_window_url(link, &app.state.settings.theme, &accent).ok_or_else(|| "The Strategy window's address was not one this chat's host gives.".to_string())?;
    let origin = loopback_origin(&url).unwrap_or_default().to_string();
    let title = app.state.chat_title(key).unwrap_or_else(|| "Chat".into());
    let mut builder = WindowBuilder::new()
        .with_title(format!("{title} — Strategy"))
        .with_min_inner_size(LogicalSize::new(720.0, 460.0))
        .with_inner_size(LogicalSize::new(1280.0, 800.0));
    if let Ok(icon) = Icon::from_resource(1, None) {
        builder = builder.with_window_icon(Some(icon));
    }
    let window = builder.build(target).map_err(|e| format!("Could not open the Strategy window: {e}"))?;
    apply_theme(&window, &app.state.settings.theme);
    let (from, proxy) = (window.id(), proxy.clone());
    let webview = WebViewBuilder::new_with_web_context(web_context)
        .with_url(url)
        .with_additional_browser_args(BROWSER_ARGS)
        .with_devtools(cfg!(debug_assertions))
        .with_browser_accelerator_keys(false)
        .with_default_context_menus(cfg!(debug_assertions))
        .with_ipc_handler(move |request: Request<String>| {
            let _ = proxy.send_event(UserEvent::StrategyIpc { window: from, body: request.body().clone() });
        })
        // Only this chat's own host: the page stays on its address (a fragment change for a fresh link included).
        .with_navigation_handler(move |to| to == "about:blank" || loopback_origin(&to) == Some(origin.as_str()))
        .with_new_window_req_handler(|_url, _features| NewWindowResponse::Deny)
        .build(&window)
        .map_err(|e| format!("Could not show the Strategy window: {e}"))?;
    Ok(StrategyWindow { key: key.to_string(), window, webview })
}

/// A chat's acceptance tests, in their own Fire Code window, beside the chat.
fn open_acceptance_window(
    target: &tao::event_loop::EventLoopWindowTarget<UserEvent>,
    web_context: &mut WebContext,
    proxy: &EventLoopProxy<UserEvent>,
    app: &App,
    key: &str,
) -> Result<AcceptanceWindow, String> {
    let title = app.state.chat_title(key).unwrap_or_else(|| "Chat".into());
    let mut builder = WindowBuilder::new()
        .with_title(format!("{title} — Acceptance tests"))
        .with_min_inner_size(LogicalSize::new(640.0, 400.0))
        .with_inner_size(LogicalSize::new(1240.0, 780.0));
    if let Ok(icon) = Icon::from_resource(1, None) {
        builder = builder.with_window_icon(Some(icon));
    }
    let window = builder.build(target).map_err(|e| format!("Could not open the acceptance tests window: {e}"))?;
    apply_theme(&window, &app.state.settings.theme);
    let (from, proxy) = (window.id(), proxy.clone());
    let webview = WebViewBuilder::new_with_web_context(web_context)
        .with_url("sun://localhost/acceptance.html")
        .with_additional_browser_args(BROWSER_ARGS)
        .with_devtools(cfg!(debug_assertions))
        .with_browser_accelerator_keys(false)
        .with_default_context_menus(cfg!(debug_assertions))
        .with_custom_protocol("sun".into(), |_id, request| serve(request))
        .with_ipc_handler(move |request: Request<String>| {
            let _ = proxy.send_event(UserEvent::AcceptanceIpc { window: from, body: request.body().clone() });
        })
        .with_navigation_handler(|url| url.starts_with(SHELL_ORIGIN) || url.starts_with("sun:") || url == "about:blank")
        .with_new_window_req_handler(|_url, _features| NewWindowResponse::Deny)
        .build(&window)
        .map_err(|e| format!("Could not show the acceptance tests window: {e}"))?;
    Ok(AcceptanceWindow { key: key.to_string(), window, webview })
}

/// The shell's own files, from inside the exe. Nothing is fetched (invariant 4).
/// Where reports may be read from: Fire Code's data folder and every codebase's folder. Kept current
/// as codebases are added and removed; read by the frame that shows HTML reports.
static REPORT_ROOTS: std::sync::RwLock<Vec<PathBuf>> = std::sync::RwLock::new(Vec::new());

fn report_roots() -> Vec<PathBuf> {
    REPORT_ROOTS.read().map(|r| r.clone()).unwrap_or_default()
}

fn serve(request: Request<Vec<u8>>) -> Response<Cow<'static, [u8]>> {
    let path = request.uri().path();
    if path == "/report" {
        let wanted = request.uri().query().and_then(|q| q.strip_prefix("p=")).map(reports::percent_decode).unwrap_or_default();
        let read = reports::read(&report_roots(), &wanted);
        return match read {
            Ok((real, text)) if reports::kind(&real) == "html" => Response::builder()
                .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
                .header("Content-Security-Policy", reports::HTML_REPORT_POLICY)
                .body(Cow::Owned(text.into_bytes()))
                .unwrap(),
            _ => Response::builder().status(StatusCode::NOT_FOUND).body(Cow::Borrowed(&b""[..])).unwrap(),
        };
    }
    if path == "/alert-html" {
        // An alert's own HTML, recorded by another process: shown in a sandboxed frame, no script, nothing fetched.
        let query = request.uri().query().unwrap_or("");
        let param = |name: &str| query.split('&').find_map(|pair| pair.strip_prefix(&format!("{name}="))).map(reports::percent_decode).unwrap_or_default();
        // `v=agent`: the agent's repair of it, when the alert has one (`alerts::repaired_path`).
        let file = |root: &std::path::Path| if param("v") == "agent" { alerts::repaired_path(root, &param("f"), &param("k")) } else { alerts::html_path(root, &param("f"), &param("k")) };
        let html = alerts::ROOT.get().and_then(|root| std::fs::read_to_string(file(root)).ok());
        return match html {
            Some(html) => Response::builder()
                .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
                .header("Content-Security-Policy", alerts::ALERT_POLICY)
                .body(Cow::Owned(alerts::alert_page(&html, param("dark") == "1", Some(param("a").as_str())).into_bytes()))
                .unwrap(),
            None => Response::builder().status(StatusCode::NOT_FOUND).body(Cow::Borrowed(&b""[..])).unwrap(),
        };
    }
    let (body, kind): (&'static str, &str) = match path {
        "/" | "/index.html" => (INDEX_HTML, "text/html; charset=utf-8"),
        "/shell.css" => (SHELL_CSS, "text/css; charset=utf-8"),
        "/shell.js" => (SHELL_JS, "text/javascript; charset=utf-8"),
        "/monitor.html" => (MONITOR_HTML, "text/html; charset=utf-8"),
        "/monitor.css" => (MONITOR_CSS, "text/css; charset=utf-8"),
        "/monitor.js" => (MONITOR_JS, "text/javascript; charset=utf-8"),
        "/alerts.html" => (ALERTS_HTML, "text/html; charset=utf-8"),
        "/alerts.css" => (ALERTS_CSS, "text/css; charset=utf-8"),
        "/alerts.js" => (ALERTS_JS, "text/javascript; charset=utf-8"),
        "/acceptance.html" => (ACCEPTANCE_HTML, "text/html; charset=utf-8"),
        "/acceptance.css" => (ACCEPTANCE_CSS, "text/css; charset=utf-8"),
        "/acceptance.js" => (ACCEPTANCE_JS, "text/javascript; charset=utf-8"),
        "/vendor/xterm.js" if edition::open_code() => (XTERM_JS, "text/javascript; charset=utf-8"),
        "/vendor/xterm.css" if edition::open_code() => (XTERM_CSS, "text/css; charset=utf-8"),
        "/vendor/addon-fit.js" if edition::open_code() => (XTERM_FIT_JS, "text/javascript; charset=utf-8"),
        "/opencode.js" if edition::open_code() => (OPENCODE_JS, "text/javascript; charset=utf-8"),
        "/icon.png" => {
            return Response::builder()
                .header(header::CONTENT_TYPE, "image/png")
                .body(Cow::Borrowed(icon_png()))
                .unwrap();
        }
        _ => {
            return Response::builder().status(StatusCode::NOT_FOUND).body(Cow::Borrowed(&b""[..])).unwrap();
        }
    };
    Response::builder()
        .header(header::CONTENT_TYPE, kind)
        // Frames only from the hosts Fire Code started, which listen on loopback; nothing else at all.
        .header(
            "Content-Security-Policy",
            // Fire Open Code's terminal (xterm.js) writes its colours into a <style> element; styles only, never scripts.
            if edition::open_code() {
                "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; \
                 frame-src 'self' http://127.0.0.1:*; connect-src 'self'; base-uri 'none'; form-action 'none'"
            } else {
                "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; \
                 frame-src 'self' http://127.0.0.1:*; connect-src 'self'; base-uri 'none'; form-action 'none'"
            },
        )
        .body(Cow::Borrowed(body.as_bytes()))
        .unwrap()
}

/// The title bar and the Mica behind the sidebar follow Fire Code's theme, so a dark Fire Code on a light
/// Windows is dark all the way to the window frame. "system" hands both back to Windows.
fn apply_theme(window: &Window, theme: &str) {
    let chosen = match theme {
        "light" => Some(Theme::Light),
        "dark" => Some(Theme::Dark),
        _ => None,
    };
    window.set_theme(chosen);
    let dark = match theme {
        "light" => Some(false),
        "dark" => Some(true),
        _ => None,
    };
    // Absent on Windows 10, where the page paints its own background.
    let _ = window_vibrancy::apply_mica(window, dark);
}

fn send(webview: &WebView, message: Value) {
    let script = format!("window.__sun && window.__sun.receive({message})");
    let _ = webview.evaluate_script(&script);
}

fn folder_name(path: &str) -> String {
    Path::new(path).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.to_string())
}

impl App {
    fn project_views(&self) -> Value {
        let names = state::mention_names(&self.state.projects);
        Value::Array(
            self.state
                .projects
                .iter()
                .zip(names)
                .map(|(p, (_, mention))| {
                    json!({
                        "id": p.id,
                        "name": p.name,
                        // What other codebases' chats call it: `@<mention>:path`.
                        "mention": mention,
                        "path": p.path,
                        "configMode": p.config_mode,
                        "configFile": p.config_file,
                        // The file its chats run on when one is chosen for every codebase.
                        "configInUse": self.state.config_file(&p.id),
                        "configSource": p.config_source,
                        "keepAwake": p.keep_awake,
                        "accent": p.accent,
                        "chats": p.chats,
                        // Put away with Archive, offered by New chat; newest first.
                        "archived": p.archived.iter().rev().collect::<Vec<_>>(),
                        // The first chat's name once renamed. Missing here, a rename was saved and never shown.
                        "firstChatName": p.first_chat_name,
                        "fireCode": p.fire_code,
                        "hasWorkspaceConfig": configs::has_workspace_config(&p.path),
                        "missing": !Path::new(&p.path).is_dir(),
                        // The editors its menus offer: what the folder says it is opened in, else VS Code and the JetBrains IDEs here.
                        "editors": editors::offered_json(Path::new(&p.path)),
                        // Never the token: which credential holds it, by name.
                        "hub": p.hub.as_ref().map(|h| json!({
                            "url": h.url, "user": h.user, "server": h.server, "folders": h.folders, "kernel": h.kernel,
                            "credential": h.credential, "credentialLabel": h.credential.as_ref().and_then(|c| self.vault.label_of(c)),
                        })),
                    })
                })
                .collect(),
        )
    }

    fn statuses(&self) -> Value {
        let mut map = serde_json::Map::new();
        let mut total = 0u64;
        for (id, rt) in &self.runtime {
            total += rt.memory;
            // The chat kept ready is nobody's yet: its memory counts, it does not.
            if self.spare.is(id) {
                continue;
            }
            map.insert(
                id.clone(),
                json!({
                    "phase": rt.phase.word(),
                    "agent": rt.agent,
                    "memory": rt.memory,
                    "error": rt.error,
                    "unread": rt.unread,
                    "schedule": rt.woke_for_schedule,
                    "waiting": rt.waiting_for,
                    // Starts once Fire Code has prepared what every chat shares (prepare.rs).
                    "preparing": self.prepare.holding(id),
                }),
            );
        }
        // Everything Fire Code uses, as Task Manager counts it; the codebases' own sum where that cannot be read.
        let whole = host::tree_memory();
        json!({ "type": "status", "statuses": map, "totalMemory": if whole > 0 { whole } else { total } })
    }

    /// The saved credentials and where each is used - names only, never a value.
    fn push_credentials(&self, webview: &WebView) {
        match self.vault.list() {
            Ok(mut list) => {
                // A credential feeding a Fire Code environment variable is in use too: say where.
                for item in &mut list {
                    let id = item["id"].as_str().unwrap_or_default().to_string();
                    let users: Vec<Value> = self
                        .state
                        .settings
                        .env
                        .iter()
                        .filter(|v| v.credential.as_deref().and_then(|c| c.split_once('#')).map(|(i, _)| i == id).unwrap_or(false))
                        .map(|v| Value::String(format!("Fire Code environment: {}", v.name)))
                        .collect();
                    if let (false, Some(used)) = (users.is_empty(), item["usedBy"].as_array_mut()) {
                        used.extend(users);
                    }
                }
                send(webview, json!({ "type": "credentials", "credentials": list, "pipe": share::pipe_name() }))
            }
            Err(text) => send(webview, json!({ "type": "notice", "level": "error", "text": text })),
        }
    }

    fn push_projects(&self, webview: &WebView) {
        self.update_report_roots();
        send(webview, json!({ "type": "projects", "projects": self.project_views(), "fireCode": self.fire_code_offer() }));
    }

    /// A new branch chat's folder, now that git has answered (Command::NewBranchChat).
    fn branch_ready(&mut self, id: &str, outcome: BranchOutcome, webview: &WebView) {
        let Some(p) = self.state.project(id).cloned() else { return };
        let (folder, local) = match outcome {
            BranchOutcome::Failed(text) => {
                send(webview, json!({ "type": "branchFailed", "id": p.id, "error": text }));
                return;
            }
            BranchOutcome::Main => {
                self.select(&p.id, webview);
                send(webview, json!({ "type": "select", "id": p.id }));
                return;
            }
            BranchOutcome::Open { path, branch } => {
                let same = |a: &str| a.to_lowercase().replace('/', "\\") == path.to_lowercase().replace('/', "\\");
                if let Some(chat) = p.chats.iter().find(|c| c.folder.as_deref().map(same).unwrap_or(false)) {
                    let key = format!("{}~{}", p.id, chat.id);
                    self.select(&key, webview);
                    send(webview, json!({ "type": "select", "id": key }));
                    return;
                }
                (path, branch)
            }
            BranchOutcome::Made { path, branch, setup_error } => {
                if let Some(text) = setup_error {
                    send(webview, json!({ "type": "notice", "level": "error", "text": text }));
                }
                (path, branch)
            }
        };
        let on_disk = state::chat_numbers_on_disk(&self.paths.project_dir(&p.id));
        let Some(project) = self.state.project_mut(&p.id) else { return };
        let next = project.next_chat_id(&on_disk);
        project.last_chat = next;
        project.chats.push(state::Chat { id: next, name: format!("Chat {next}"), folder: Some(folder), branch: Some(local) });
        let key = format!("{}~{}", project.id, next);
        self.state.save(&self.paths);
        self.push_projects(webview);
        self.select(&key, webview);
        send(webview, json!({ "type": "select", "id": key }));
    }

    /// A branch folder removed (Command::CloseBranch): its chat goes with it.
    fn branch_closed(&mut self, id: &str, folder: &str, chat: u32, result: Result<(), String>, webview: &WebView) {
        if let Err(text) = result {
            send(webview, json!({ "type": "notice", "level": "error", "text": format!("Could not remove {folder}: {text}. If a program still has it open, close that first.") }));
            send(webview, self.statuses());
            return;
        }
        if let Some(p) = self.state.project_mut(id) {
            p.last_chat = p.last_chat.max(chat);
            p.chats.retain(|c| c.id != chat);
        }
        self.delete_chat_folder(id, webview);
        let first = state::project_of(id).to_string();
        if self.active.as_deref() == Some(id) {
            self.select(&first, webview);
            send(webview, json!({ "type": "select", "id": first }));
        }
        self.state.save(&self.paths);
        self.push_projects(webview);
        send(webview, json!({ "type": "removed", "id": id }));
        send(webview, self.statuses());
        send(webview, json!({ "type": "notice", "level": "info", "text": format!("Closed the branch folder {folder}. The branch is still in the repository.") }));
    }

    fn handle_ipc(&mut self, body: &str, window: &Window, webview: &WebView) {
        let command: Command = match serde_json::from_str(body) {
            Ok(c) => c,
            Err(error) => {
                send(webview, json!({ "type": "notice", "level": "error", "text": format!("Fire Code did not understand a request: {error}") }));
                return;
            }
        };
        match command {
            Command::Ready => {
                // Fire Open Code: codebases taken from Fire Code before their chats came along get them, once.
                if edition::open_code() {
                    self.take_fire_code_chats(None);
                }
                send(
                    webview,
                    json!({
                        "type": "init",
                        "version": VERSION,
                        // Fire Open Code: each chat is OpenCode in a terminal, with the Light Code page in a side panel.
                        "openCode": edition::open_code(),
                        "fireCode": self.fire_code_offer(),
                        "appName": edition::name(),
                        "projects": self.project_views(),
                        "settings": self.state.settings,
                        "accent": system::accent_colour(),
                        "hasSource": system::source_archive().is_some(),
                        "dataFolder": self.paths.root.to_string_lossy(),
                    }),
                );
                self.announce_spare(webview);
                // Every live host's link again: a reloaded page has lost its frames.
                for (id, rt) in &self.runtime {
                    if let Some(url) = &rt.url {
                        send(webview, json!({ "type": "url", "id": id, "url": url }));
                    }
                }
                send(webview, self.statuses());
                send(webview, self.script_status());
                send(webview, self.git_message());
                if self.monitoring.settings.enabled {
                    self.monitor_scan();
                }
                self.push_monitors(webview);
                self.push_agentic(webview);
                send(webview, json!({ "type": "acceptance", "summaries": self.acceptance.summaries() }));
                self.refresh_git(None);
                send(webview, self.prepare_status());
                // Once per launch, like the start below: a reloaded page does not prepare again.
                if !self.launched {
                    self.prepare_now(webview);
                }
                self.start_on_launch();
            }
            Command::PickFolder => {
                let picked = rfd::FileDialog::new().set_title("Choose a codebase folder").set_parent(window).pick_folder();
                if let Some(folder) = picked {
                    let path = folder.to_string_lossy().into_owned();
                    let existing = self.state.projects.iter().find(|p| configs::same_path(&p.path, &path)).map(|p| p.id.clone());
                    send(
                        webview,
                        json!({
                            "type": "folderPicked",
                            "path": path,
                            "name": folder_name(&path),
                            "hasWorkspaceConfig": configs::has_workspace_config(&path),
                            "existingId": existing,
                        }),
                    );
                }
            }
            Command::SaveEnvironment { path_prefix, env, startup_script } => {
                let startup_script = startup_script.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
                if let Some(script) = &startup_script {
                    if let Err(text) = environment::check_script(script) {
                        send(webview, json!({ "type": "environmentSaved", "ok": false, "error": text }));
                        return;
                    }
                }
                let script_changed = startup_script != self.state.settings.startup_script;
                let path_prefix: Vec<String> = path_prefix.into_iter().map(|f| f.trim().to_string()).collect();
                let env: Vec<environment::EnvVar> = env
                    .into_iter()
                    .map(|v| environment::EnvVar { name: v.name.trim().to_string(), ..v })
                    .collect();
                match environment::validate(&path_prefix, &env) {
                    Err(text) => send(webview, json!({ "type": "environmentSaved", "ok": false, "error": text })),
                    Ok(()) => {
                        self.state.settings.path_prefix = path_prefix;
                        self.state.settings.env = env;
                        self.state.settings.startup_script = startup_script;
                        self.state.save(&self.paths);
                        if script_changed {
                            self.run_startup_script();
                            send(webview, self.script_status());
                        }
                        self.env_warned = false;
                        let running = self.runtime.values().filter(|r| r.process.is_some()).count();
                        send(webview, json!({ "type": "settings", "settings": self.state.settings }));
                        send(
                            webview,
                            json!({
                                "type": "environmentSaved", "ok": true, "running": running,
                                "folders": environment::folder_status(&self.state.settings.path_prefix),
                            }),
                        );
                        self.push_credentials(webview);
                    }
                }
            }
            Command::OpenReport { path } => self.show_report(&path, webview),
            Command::Reports { id } => {
                let dir = self.paths.project_dir(state::project_of(&id));
                let items: Vec<Value> = reports::list(&dir)
                    .into_iter()
                    .map(|(path, name, modified)| json!({ "path": path, "name": name, "modified": modified }))
                    .collect();
                send(webview, json!({ "type": "reports", "id": id, "reports": items }));
            }
            Command::OpenReportExternally { path } => {
                if let Ok(real) = reports::allowed(&report_roots(), &path) {
                    system::open_with_default_app(&reports::plain(&real));
                }
            }
            Command::RevealReport { path } => {
                if let Ok(real) = reports::allowed(&report_roots(), &path) {
                    let shown = reports::plain(&real);
                    use std::os::windows::process::CommandExt;
                    let _ = std::process::Command::new("explorer.exe").raw_arg(format!("/select,\"{shown}\"")).spawn();
                }
            }
            Command::RunScript => {
                self.run_startup_script();
                send(webview, self.script_status());
            }
            Command::PickScript => {
                let picked = rfd::FileDialog::new()
                    .set_title("Choose a startup script")
                    .add_filter("Scripts", &["cmd", "bat", "ps1"])
                    .set_parent(window)
                    .pick_file();
                if let Some(file) = picked {
                    send(webview, json!({ "type": "scriptPicked", "path": file.to_string_lossy() }));
                }
            }
            Command::CheckFolders { path_prefix } => {
                send(webview, json!({ "type": "folderStatus", "folders": environment::folder_status(&path_prefix) }));
            }
            Command::PtyInput { id, data } => self.pty_input(&id, &data),
            Command::PtyResize { id, cols, rows } => self.pty_resize(&id, cols, rows),
            Command::PtyRestart { id } => self.pty_restart(&id, webview),
            Command::PtyOpen { id } => self.pty_open(&id),
            Command::OpenCodeWeb { id } => self.opencode_web(&id, webview),
            Command::ImportFireCode { ids } => self.import_fire_code(&ids, webview),
            Command::TakeFireCodeChats { id } => {
                let added = self.take_fire_code_chats(Some(&id));
                self.push_projects(webview);
                let text = match added {
                    0 => "Every Fire Code chat of this codebase already has a tab here.".to_string(),
                    1 => "Added 1 chat from Fire Code, by its name. Its OpenCode conversation starts fresh.".to_string(),
                    n => format!("Added {n} chats from Fire Code, by their names. Their OpenCode conversations start fresh."),
                };
                send(webview, json!({ "type": "notice", "level": "info", "text": text }));
            }
            Command::PickPath { id, purpose, kind, extensions } => {
                // Only a chat that exists, and only an answer the user chose in a Windows dialog.
                if !self.state.has_chat(&id) || purpose.len() > 200 {
                    return;
                }
                let mut dialog = rfd::FileDialog::new().set_parent(window);
                if let Some(project) = self.state.project(&id) {
                    if Path::new(&project.path).is_dir() {
                        dialog = dialog.set_directory(&project.path);
                    }
                }
                let picked = if kind == "folder" {
                    dialog.set_title("Choose a folder").pick_folder()
                } else {
                    let names: Vec<&str> = extensions.iter().map(|e| e.trim_start_matches('.')).filter(|e| !e.is_empty() && e.len() <= 10).collect();
                    let dialog = if names.is_empty() { dialog } else { dialog.add_filter("Files", &names) };
                    dialog.set_title("Choose a file").pick_file()
                };
                if let Some(path) = picked {
                    send(webview, json!({ "type": "pathPicked", "id": id, "purpose": purpose, "path": path.to_string_lossy() }));
                }
            }
            Command::SaveFile { id, request_id, name, data } => {
                if !self.state.has_chat(&id) {
                    return;
                }
                let answer = |path: Option<String>, error: Option<String>| {
                    send(webview, json!({ "type": "fileSaved", "id": id, "requestId": request_id, "path": path, "error": error }));
                };
                // Generous for a diagram (a PNG is a few hundred KB) and a bound on what the page may hand over.
                if data.len() > 28 * 1024 * 1024 {
                    return answer(None, Some("That file is too large to save from here.".into()));
                }
                let Some(bytes) = files::decode_base64(&data) else {
                    return answer(None, Some("The file arrived damaged - try again.".into()));
                };
                let name = files::safe_file_name(&name);
                let mut dialog = rfd::FileDialog::new().set_parent(window).set_title("Save as").set_file_name(&name);
                if let Some(extension) = Path::new(&name).extension().and_then(|e| e.to_str()) {
                    dialog = dialog.add_filter(&extension.to_uppercase(), &[extension]);
                }
                if let Some(dir) = dirs_downloads() {
                    dialog = dialog.set_directory(dir);
                }
                match dialog.save_file() {
                    None => answer(None, None),
                    Some(path) => match std::fs::write(&path, &bytes) {
                        Ok(()) => answer(Some(path.to_string_lossy().into_owned()), None),
                        Err(error) => answer(None, Some(format!("Could not write {}: {error}", path.display()))),
                    },
                }
            }
            Command::PickEnvFolder { index } => {
                let picked = rfd::FileDialog::new().set_title("Choose a folder to put on PATH").set_parent(window).pick_folder();
                if let Some(folder) = picked {
                    send(webview, json!({ "type": "envFolderPicked", "index": index, "path": folder.to_string_lossy() }));
                }
            }
            Command::OpenCodeProgram => self.opencode_program_status(webview),
            Command::PickOpenCodeProgram => {
                let picked = rfd::FileDialog::new()
                    .set_title("Choose OpenCode (opencode.exe, or npm's opencode.cmd)")
                    .add_filter("OpenCode", &["exe", "cmd", "ps1"])
                    .add_filter("Any file", &["*"])
                    .set_parent(window)
                    .pick_file();
                if let Some(file) = picked {
                    self.save_opencode_program(Some(file.to_string_lossy().into_owned()), webview);
                }
            }
            Command::SaveOpenCodeProgram { path } => self.save_opencode_program(path, webview),
            Command::RestartAll => {
                let running: Vec<String> = self.runtime.iter().filter(|(k, r)| r.process.is_some() && !self.spare.is(k)).map(|(k, _)| k.clone()).collect();
                self.drop_spare(false, webview);
                for key in &running {
                    self.stop(key, Phase::Stopped);
                    self.start(key, webview);
                }
                send(webview, json!({ "type": "notice", "level": "info", "text": format!("Restarted {} agent(s) with the new environment.", running.len()) }));
            }
            Command::PickConfig => {
                let picked = rfd::FileDialog::new()
                    .set_title("Choose a Light Code config.json")
                    .add_filter("Light Code settings", &["json"])
                    .set_parent(window)
                    .pick_file();
                if let Some(file) = picked {
                    send(webview, json!({ "type": "configPicked", "path": file.to_string_lossy() }));
                }
            }
            Command::Sources => {
                let ours: Vec<(String, String)> =
                    self.state.projects.iter().map(|p| (p.name.clone(), p.config_file.clone())).collect();
                send(
                    webview,
                    json!({
                        "type": "sources",
                        "sources": configs::find_sources(&ours),
                        "recent": configs::find_recent_codebases()
                            .into_iter()
                            .filter(|r| !self.state.projects.iter().any(|p| configs::same_path(&p.path, &r.path)))
                            .collect::<Vec<_>>(),
                    }),
                );
            }
            Command::Add { path, name, mode, source } => self.add(path, name, mode, source, webview),
            Command::AddHub { name, hub, mode, source } => self.add_hub(name, hub, mode, source, webview),
            Command::UpdateHub { id, hub } => self.update_hub(&id, hub, webview),
            Command::Remove { id } => {
                for key in self.state.chat_keys(&id) {
                    self.runtime.remove(&key);
                }
                self.state.projects.retain(|p| p.id != id);
                if self.active.as_deref() == Some(id.as_str()) {
                    self.active = None;
                }
                self.state.save(&self.paths);
                self.push_projects(webview);
                send(webview, json!({ "type": "removed", "id": id }));
                send(webview, self.statuses());
            }
            Command::Select { id } => self.select(&id, webview),
            Command::Start { id } | Command::Restart { id } => {
                self.stop(&id, Phase::Stopped);
                if let Some(rt) = self.runtime.get_mut(&id) {
                    rt.restarts.forget();
                }
                self.start(&id, webview);
            }
            Command::Sleep { id } => {
                self.stop(&id, Phase::Sleeping);
                send(webview, json!({ "type": "unload", "id": id }));
                send(webview, self.statuses());
            }
            Command::AgentState { id, state, finished, reason } => self.agent_state(&id, state, finished, reason, window, webview),
            Command::Settings { patch } => {
                let mut current = serde_json::to_value(&self.state.settings).unwrap_or(Value::Null);
                if let (Some(target), Some(changes)) = (current.as_object_mut(), patch.as_object()) {
                    for (k, v) in changes {
                        if k != "window" && k != "env" && k != "pathPrefix" {
                            target.insert(k.clone(), v.clone());
                        }
                    }
                }
                if let Ok(mut settings) = serde_json::from_value::<state::Settings>(current) {
                    settings.font = settings.font.sanitized();
                    let theme_changed = settings.theme != self.state.settings.theme;
                    self.appearance_changed |= theme_changed || settings.accent != self.state.settings.accent || settings.font != self.state.settings.font;
                    self.state.settings = settings;
                    self.state.save(&self.paths);
                    if theme_changed {
                        apply_theme(window, &self.state.settings.theme);
                    }
                }
                send(webview, json!({ "type": "settings", "settings": self.state.settings }));
            }
            Command::Agentic { id, op, args } => self.agentic_command(&id, &op, &args, webview),
            Command::Monitor { op, args } => {
                let was_on = self.monitoring.settings.enabled;
                let answer = self.monitor_op(&op, &args, monitoring::Origin::User, webview);
                send(
                    webview,
                    match &answer {
                        Ok(data) => json!({ "type": "monitorReply", "op": op, "ok": true, "data": data }),
                        Err(error) => json!({ "type": "monitorReply", "op": op, "ok": false, "error": error }),
                    },
                );
                // Switched on or off: idle chats start again with (or without) the monitoring tools.
                if self.monitoring.settings.enabled != was_on {
                    self.monitoring_switched(webview);
                    if self.monitoring.settings.enabled {
                        self.monitor_scan();
                    }
                    self.push_monitors(webview);
                }
            }
            Command::KeepAwake { id, on } => {
                if let Some(p) = self.state.project_mut(&id) {
                    p.keep_awake = on;
                }
                self.state.save(&self.paths);
                self.push_projects(webview);
            }
            Command::Rename { id, name } => {
                let name = name.trim().to_string();
                if !name.is_empty() {
                    if let Some(p) = self.state.project_mut(&id) {
                        p.name = name;
                    }
                    self.state.save(&self.paths);
                }
                self.push_projects(webview);
            }
            Command::Reorder { ids } => {
                let mut ordered: Vec<Project> = ids.iter().filter_map(|id| self.state.project(id).cloned()).collect();
                for p in &self.state.projects {
                    if !ids.contains(&p.id) {
                        ordered.push(p.clone());
                    }
                }
                self.state.projects = ordered;
                self.state.save(&self.paths);
                self.push_projects(webview);
            }
            Command::GlobalConfig { file, again } => {
                if again {
                    self.prepare_now(webview);
                } else {
                    self.set_global_config(file, webview);
                }
            }
            Command::ChangeConfig { id, mode, source } => {
                match self.resolve_config(&id, mode, source.as_deref()) {
                    Ok((file, source)) => {
                        if let Some(p) = self.state.project_mut(&id) {
                            p.config_mode = mode;
                            p.config_file = file;
                            p.config_source = source;
                        }
                        self.state.save(&self.paths);
                        self.push_projects(webview);
                        // The host reads its settings file once, at start - every chat's host.
                        for key in self.state.chat_keys(&id) {
                            if self.runtime.get(&key).map(|r| r.process.is_some()).unwrap_or(false) {
                                self.stop(&key, Phase::Stopped);
                                self.start(&key, webview);
                            }
                        }
                    }
                    Err(text) => send(webview, json!({ "type": "notice", "level": "error", "text": text })),
                }
            }
            // A chat key opens that chat's own folder - a branch chat's branch folder - so it can be run and debugged there.
            Command::OpenInEditor { id, editor } => {
                if let (Some(folder), Some(editor)) = (self.state.chat_folder(&id), editors::Editor::from_id(&editor)) {
                    if let Err(text) = editors::open(editor, &folder) {
                        send(webview, json!({ "type": "notice", "level": "error", "text": text }));
                    }
                }
            }
            Command::OpenVsCode { id } => {
                if let Some(folder) = self.state.chat_folder(&id) {
                    if !system::open_in_vscode(&folder) {
                        send(webview, json!({ "type": "notice", "level": "error", "text": "VS Code's `code` command was not found on PATH." }));
                    }
                }
            }
            Command::GitCommitPush { id, message } => self.git_action(&id, Some(message)),
            Command::GitPull { id } => self.git_action(&id, None),
            Command::OpenExplorer { id } => {
                if let Some(folder) = self.state.chat_folder(&id) {
                    system::open_in_explorer(&folder);
                }
            }
            Command::Acceptance { id } => self.open_acceptance(&id),
            Command::AcceptanceSummary { id } => {
                if self.state.has_chat(&id) {
                    self.acceptance_refresh(&id);
                }
            }
            Command::OpenLog { id } => {
                let log = self.paths.log_file(&id);
                if log.is_file() {
                    system::open_with_default_app(&log.to_string_lossy());
                } else {
                    send(webview, json!({ "type": "notice", "level": "info", "text": "No log yet - the agent has not been started." }));
                }
            }
            Command::OpenDataFolder => system::open_in_explorer(&self.paths.root.to_string_lossy()),
            Command::ExportSource => self.export_source(window, webview),
            Command::Credentials => self.push_credentials(webview),
            Command::SaveCredential { id, label, kind, note, values } => {
                match self.vault.save(id, &label, &kind, note, &values) {
                    Ok(_) => {
                        send(webview, json!({ "type": "credentialSaved" }));
                        self.push_credentials(webview);
                    }
                    Err(text) => send(webview, json!({ "type": "credentialError", "text": text })),
                }
            }
            Command::ExportCredentials { ids, passphrase } => match self.vault.export(&ids, &passphrase) {
                Err(text) => send(webview, json!({ "type": "credentialError", "text": text })),
                Ok((text, count)) => {
                    let target = rfd::FileDialog::new()
                        .set_title("Save the credentials file")
                        .set_file_name("credentials.sunkeys")
                        .add_filter("Fire Code credentials", &["sunkeys"])
                        .set_parent(window)
                        .save_file();
                    if let Some(target) = target {
                        match std::fs::write(&target, text) {
                            Ok(()) => {
                                send(webview, json!({ "type": "credentialSaved" }));
                                send(webview, json!({ "type": "notice", "level": "info", "text": format!("Exported {count} credential(s) to {}. Send the passphrase separately from the file.", target.display()) }));
                            }
                            Err(e) => send(webview, json!({ "type": "credentialError", "text": format!("Could not write {}: {e}", target.display()) })),
                        }
                    }
                }
            },
            Command::ChooseCredentialImport => {
                let picked = rfd::FileDialog::new()
                    .set_title("Import credentials")
                    .add_filter("Fire Code credentials", &["sunkeys"])
                    .set_parent(window)
                    .pick_file();
                if let Some(file) = picked {
                    match std::fs::read_to_string(&file) {
                        Ok(text) => {
                            self.import_text = Some(text);
                            self.import_items = None;
                            send(webview, json!({ "type": "importNeedsPassphrase", "file": file.to_string_lossy() }));
                        }
                        Err(e) => send(webview, json!({ "type": "notice", "level": "error", "text": format!("Could not read {}: {e}", file.display()) })),
                    }
                }
            }
            Command::OpenCredentialImport { passphrase } => {
                let Some(text) = self.import_text.as_deref() else { return };
                match vault::Vault::open_export(text, &passphrase) {
                    Ok(items) => {
                        let preview: Vec<Value> = items
                            .iter()
                            .map(|i| json!({ "label": i.label, "kind": i.kind, "exists": self.vault.has_label(&i.label) }))
                            .collect();
                        self.import_items = Some(items);
                        send(webview, json!({ "type": "importPreview", "items": preview }));
                    }
                    Err(text) => send(webview, json!({ "type": "credentialError", "text": text })),
                }
            }
            Command::ImportCredentials { indexes } => {
                let items = self.import_items.take().unwrap_or_default();
                self.import_text = None;
                let chosen: Vec<vault::Portable> = items.into_iter().enumerate().filter(|(i, _)| indexes.contains(i)).map(|(_, c)| c).collect();
                match self.vault.import_portable(&chosen) {
                    Ok(count) => {
                        send(webview, json!({ "type": "credentialSaved" }));
                        send(webview, json!({ "type": "notice", "level": "info", "text": format!("Imported {count} credential(s).") }));
                        self.push_credentials(webview);
                    }
                    Err(text) => send(webview, json!({ "type": "credentialError", "text": text })),
                }
            }
            Command::ExportSetup { settings } => self.export_setup(settings, window, webview),
            Command::ChooseSetupImport => self.choose_setup_import(window, webview),
            Command::ExportMonitoring { settings, feeds, groups, monitors } => {
                let file = self.monitoring_export(settings, &feeds, &groups, &monitors);
                if file.settings.is_none() && file.feeds.is_empty() && file.groups.is_empty() && file.monitors.is_empty() {
                    return send(webview, json!({ "type": "notice", "level": "info", "text": "Tick at least one thing to export." }));
                }
                let Ok(text) = serde_json::to_string_pretty(&file) else { return };
                let target = rfd::FileDialog::new()
                    .set_title("Save the monitoring set-up")
                    .set_file_name("fire-code-monitoring.json")
                    .add_filter("Fire Code monitoring", &["json"])
                    .set_parent(window)
                    .save_file();
                let Some(target) = target else { return };
                let what = format!("{} alert feed(s), {} group(s), {} monitor(s){}", file.feeds.len(), file.groups.len(), file.monitors.len(), if file.settings.is_some() { " and the monitoring settings" } else { "" });
                match std::fs::write(&target, text) {
                    Ok(()) => send(webview, json!({ "type": "notice", "level": "info", "text": format!("Exported {what} to {}. No connection passwords, providers or tool grants are in it.", target.display()) })),
                    Err(e) => send(webview, json!({ "type": "notice", "level": "error", "text": format!("Could not write {}: {e}", target.display()) })),
                }
            }
            Command::ChooseMonitoringImport => {
                let Some(path) = rfd::FileDialog::new().set_title("Import a monitoring set-up").add_filter("Fire Code monitoring", &["json"]).set_parent(window).pick_file() else { return };
                match std::fs::read_to_string(&path).map_err(|e| format!("Could not read {}: {e}", path.display())).and_then(|t| monitoring::monitoring_share::parse(&t)) {
                    Ok(file) => {
                        let preview = self.monitoring_import_preview(&file);
                        self.monitoring_import_file = Some(file);
                        send(webview, preview);
                    }
                    Err(text) => send(webview, json!({ "type": "notice", "level": "error", "text": text })),
                }
            }
            Command::ImportMonitoring { settings, feeds, groups, monitors, store_id } => {
                let Some(file) = self.monitoring_import_file.clone() else {
                    return send(webview, json!({ "type": "notice", "level": "error", "text": "Choose the file again (Monitoring settings → Import)." }));
                };
                match self.monitoring_import(&file, settings, &feeds, &groups, &monitors, store_id.as_deref()) {
                    Ok(text) => {
                        self.monitoring_import_file = None;
                        send(webview, json!({ "type": "monitoringImported", "ok": true, "text": text }));
                        self.push_monitors(webview);
                    }
                    Err(text) => send(webview, json!({ "type": "monitoringImported", "ok": false, "text": text })),
                }
            }
            Command::PickSetupFolder { index } => {
                let picked = rfd::FileDialog::new().set_title("Choose this codebase's folder").set_parent(window).pick_folder();
                if let Some(folder) = picked {
                    let path = folder.to_string_lossy().into_owned();
                    let added = self.state.projects.iter().any(|p| configs::same_path(&p.path, &path));
                    send(webview, json!({ "type": "setupFolderPicked", "index": index, "path": path, "added": added }));
                }
            }
            Command::ImportSetup { items } => self.import_setup(items, webview),
            Command::ScanJetBrains => {
                let keys = configs::node_host_keys();
                if keys.is_empty() {
                    send(webview, json!({ "type": "notice", "level": "info", "text": "No saved keys were found for Light Code in IntelliJ or PyCharm on this computer." }));
                } else {
                    let items: Vec<Value> = keys
                        .iter()
                        .map(|(_, label, _)| json!({ "label": label, "exists": self.vault.has_label(label) }))
                        .collect();
                    self.jetbrains_keys = Some(keys);
                    send(webview, json!({ "type": "jetbrainsPreview", "items": items }));
                }
            }
            Command::ImportJetBrains { indexes } => {
                let keys = self.jetbrains_keys.take().unwrap_or_default();
                let chosen: Vec<(String, String, String)> = keys.into_iter().enumerate().filter(|(i, _)| indexes.contains(i)).map(|(_, k)| k).collect();
                match self.vault.import(&chosen) {
                    Ok(labels) => {
                        send(webview, json!({ "type": "credentialSaved" }));
                        send(webview, json!({ "type": "notice", "level": "info", "text": format!("Imported {} key(s) from IntelliJ / PyCharm. Codebases linked to that config can use them now.", labels.len()) }));
                        self.push_credentials(webview);
                    }
                    Err(text) => send(webview, json!({ "type": "credentialError", "text": text })),
                }
            }
            Command::DeleteCredential { id } => {
                match self.vault.delete(&id) {
                    Ok(()) => self.push_credentials(webview),
                    Err(text) => send(webview, json!({ "type": "notice", "level": "error", "text": text })),
                }
            }
            Command::NewChat { id, archived } => {
                let _ = self.new_chat(&id, archived, None, webview);
            }
            Command::CloseChat { id, archive } => self.close_chat(&id, archive != Some(false), webview),
            Command::DeleteArchivedChat { id, chat } => {
                let Some(p) = self.state.project_mut(&id) else { return };
                if !p.archived.iter().any(|c| c.id == chat) {
                    return;
                }
                p.archived.retain(|c| c.id != chat);
                p.last_chat = p.last_chat.max(chat);
                let key = format!("{}~{}", p.id, chat);
                self.delete_chat_folder(&key, webview);
                self.state.save(&self.paths);
                self.push_projects(webview);
            }
            // Git runs off the window's thread here: on a large repository it can take minutes (reported as Fire Code
            // freezing), and the window must keep answering meanwhile.
            Command::ListBranches { id } => {
                let Some(p) = self.state.project(&id) else { return };
                let repo = PathBuf::from(&p.path);
                let name = p.name.clone();
                let proxy = self.proxy.clone();
                std::thread::spawn(move || {
                    let message = match branches::list(&repo) {
                        Ok(list) => json!({ "type": "branches", "id": id, "branches": list }),
                        Err(text) => json!({ "type": "branches", "id": id, "error": format!("Could not read the branches of {name}: {text}") }),
                    };
                    let _ = proxy.send_event(UserEvent::Page(message));
                });
            }
            Command::NewBranchChat { id, branch, from } => {
                let Some(p) = self.state.project(&id).cloned() else { return };
                let repo = PathBuf::from(&p.path);
                let chosen = branches::chosen_root(Path::new(&self.state.config_file(&p.id)));
                let proxy = self.proxy.clone();
                std::thread::spawn(move || {
                    // Open already? Its chat if it has one, else a new chat on that folder.
                    let open = branches::list(&repo).ok().and_then(|l| l.open.into_iter().find(|o| o.branch == branch && from.is_none()));
                    let outcome = match open {
                        Some(o) if o.main => BranchOutcome::Main,
                        Some(o) => BranchOutcome::Open { path: o.path, branch: o.branch },
                        None => {
                            let target = branches::folder_for(&repo, &branch, chosen.as_deref());
                            match branches::add(&repo, &branch, from.as_deref(), &target) {
                                Ok((made, local)) => BranchOutcome::Made {
                                    path: made.to_string_lossy().into_owned(),
                                    branch: local,
                                    setup_error: branches::mark_for_setup(&made).err(),
                                },
                                Err(text) => BranchOutcome::Failed(format!("Could not open {branch}: {text}")),
                            }
                        }
                    };
                    let _ = proxy.send_event(UserEvent::BranchReady { id: p.id, outcome });
                });
            }
            Command::CheckBranch { id } => {
                let Some(folder) = self.branch_folder(&id) else { return };
                let proxy = self.proxy.clone();
                std::thread::spawn(move || {
                    let message = match branches::status(Path::new(&folder)) {
                        Ok(status) => json!({ "type": "branchCheck", "id": id, "folder": folder, "status": status }),
                        Err(text) => json!({ "type": "branchCheck", "id": id, "folder": folder, "error": text }),
                    };
                    let _ = proxy.send_event(UserEvent::Page(message));
                });
            }
            Command::CloseBranch { id, force } => {
                let Some(folder) = self.branch_folder(&id) else { return };
                let Some(repo) = self.state.project(&id).map(|p| PathBuf::from(&p.path)) else { return };
                let Some(chat) = state::chat_of(&id).and_then(|c| c.parse::<u32>().ok()) else { return };
                // The agent first: its terminals and processes would hold the folder open.
                self.stop(&id, Phase::Stopped);
                self.runtime.remove(&id);
                let proxy = self.proxy.clone();
                std::thread::spawn(move || {
                    let result = branches::remove(&repo, Path::new(&folder), force);
                    let _ = proxy.send_event(UserEvent::BranchClosed { id, folder, chat, result });
                });
            }
            Command::RenameChat { id, name } => {
                // Any chat, the first included - it is the codebase's own id, and its name is kept on the
                // codebase. Kept short: it is a tab label, and a notification title.
                let name: String = name.trim().chars().filter(|c| !c.is_control()).take(60).collect();
                if !name.is_empty() {
                    match state::chat_of(&id).map(|c| c.parse::<u32>().ok()) {
                        None => {
                            if let Some(p) = self.state.project_mut(&id) {
                                p.first_chat_name = Some(name);
                            }
                        }
                        Some(Some(chat)) => {
                            if let Some(c) = self.state.project_mut(&id).and_then(|p| p.chats.iter_mut().find(|c| c.id == chat)) {
                                c.name = name;
                            }
                        }
                        Some(None) => {}
                    }
                    self.state.save(&self.paths);
                    self.push_projects(webview);
                }
            }
            Command::Instructions { id } => {
                let Some(project) = self.state.project(&id) else { return };
                let pid = project.id.clone();
                let text = std::fs::read_to_string(self.state.instructions_file(&self.paths, &pid)).unwrap_or_default();
                send(webview, json!({ "type": "instructions", "id": pid, "text": text.trim_start_matches('\u{feff}') }));
            }
            Command::SaveInstructions { id, text } => {
                let Some(project) = self.state.project(&id) else { return };
                let pid = project.id.clone();
                // Read in full by every chat on every request; the host cuts at 20,000 characters and
                // says so. This only refuses what cannot be meant.
                let result = if text.len() > 200_000 {
                    Err("Codebase instructions are limited to 200 KB - they are sent with every request.".to_string())
                } else {
                    state::write_atomic(&self.state.instructions_file(&self.paths, &pid), &text.replace("\r\n", "\n"))
                };
                match result {
                    Ok(()) => send(webview, json!({ "type": "instructionsSaved", "id": pid, "ok": true })),
                    Err(error) => send(webview, json!({ "type": "instructionsSaved", "id": pid, "ok": false, "error": error })),
                }
            }
            Command::ProjectAccent { id, accent } => {
                let valid = accent.filter(|a| a.len() == 7 && a.starts_with('#') && a[1..].chars().all(|c| c.is_ascii_hexdigit()));
                if let Some(p) = self.state.project_mut(&id) {
                    p.accent = valid.map(|a| a.to_lowercase());
                }
                self.state.save(&self.paths);
                self.push_projects(webview);
            }
            Command::SetIcon { size, rgba, png } => {
                // The title bar and taskbar follow the accent. The exe's own icon (Explorer, a pinned
                // shortcut) is fixed at build time and stays the orange one.
                if let Some(pixels) = system::base64_decode(&rgba) {
                    if pixels.len() == (size * size * 4) as usize {
                        if let Ok(icon) = Icon::from_rgba(pixels, size, size) {
                            window.set_window_icon(Some(icon));
                        }
                    }
                }
                if let Some(bytes) = system::base64_decode(&png) {
                    let _ = std::fs::write(&self.icon_file, bytes);
                }
            }
            Command::OpenExternal { url } => {
                if url.starts_with("https://") || url.starts_with("http://") {
                    system::open_with_default_app(&url);
                }
            }
        }
    }

    /// The `config.json` a codebase will be given, and what to record as its source.
    fn resolve_config(&self, id: &str, mode: ConfigMode, source: Option<&str>) -> Result<(String, Option<String>), String> {
        let own = self.paths.project_dir(id).join("config.json");
        match mode {
            ConfigMode::New => Ok((own.to_string_lossy().into_owned(), None)),
            ConfigMode::Link => {
                let source = source.ok_or("Choose the config to link to.")?;
                if !Path::new(source).is_file() {
                    return Err(format!("{source} was not found."));
                }
                Ok((source.to_string(), Some(source.to_string())))
            }
            ConfigMode::Copy => {
                let source = source.ok_or("Choose the config to copy.")?;
                std::fs::create_dir_all(self.paths.project_dir(id)).map_err(|e| e.to_string())?;
                if own.is_file() {
                    // Kept rather than overwritten: it may hold settings made since the last copy.
                    let _ = std::fs::rename(&own, own.with_extension(format!("json.{}.bak", state::now_millis())));
                }
                std::fs::copy(source, &own).map_err(|e| format!("Could not copy {source}: {e}"))?;
                Ok((own.to_string_lossy().into_owned(), Some(source.to_string())))
            }
        }
    }

    fn add(&mut self, path: String, name: String, mode: ConfigMode, source: Option<String>, webview: &WebView) {
        if !Path::new(&path).is_dir() {
            send(webview, json!({ "type": "addResult", "ok": false, "text": format!("{path} is not a folder.") }));
            return;
        }
        if let Some(existing) = self.state.projects.iter().find(|p| configs::same_path(&p.path, &path)).map(|p| p.id.clone()) {
            send(webview, json!({ "type": "addResult", "ok": true, "id": existing }));
            self.select(&existing, webview);
            return;
        }
        let id = state::new_id();
        let (config_file, config_source) = match self.resolve_config(&id, mode, source.as_deref()) {
            Ok(r) => r,
            Err(text) => {
                send(webview, json!({ "type": "addResult", "ok": false, "text": text }));
                return;
            }
        };
        let name = if name.trim().is_empty() { folder_name(&path) } else { name.trim().to_string() };
        self.state.projects.push(Project {
            id: id.clone(),
            name,
            path,
            config_mode: mode,
            config_file,
            config_source,
            keep_awake: false,
            last_used: state::now_millis(),
            accent: None,
            chats: Vec::new(),
            first_chat_name: None,
            hub: None,
            archived: Vec::new(),
            last_chat: 0,
            fire_code: None,
        });
        self.state.save(&self.paths);
        self.push_projects(webview);
        send(webview, json!({ "type": "addResult", "ok": true, "id": id }));
        self.select(&id, webview);
    }

    /// The credential a hub codebase's token lives in: the one chosen, or a typed token saved as
    /// "JupyterHub <user>@<host>" (replacing that credential's value when it already exists).
    fn hub_credential(&self, input: &hub::HubInput, settings: &hub::HubSettings, keep: Option<String>) -> Result<String, String> {
        if let Some(token) = input.token.as_ref().map(|t| t.trim().to_string()).filter(|t| !t.is_empty()) {
            let label = hub::credential_label(settings);
            let mut values = BTreeMap::new();
            values.insert("value".to_string(), token);
            return self.vault.save(self.vault.find_label(&label), &label, "secret", Some("JupyterHub API token".into()), &values);
        }
        if let Some(id) = input.credential.as_ref().filter(|c| !c.is_empty()) {
            return Ok(id.clone());
        }
        keep.ok_or_else(|| "Paste a JupyterHub token, or choose a saved credential that holds one.".to_string())
    }

    fn add_hub(&mut self, name: String, input: hub::HubInput, mode: ConfigMode, source: Option<String>, webview: &WebView) {
        let fail = |text: String| send(webview, json!({ "type": "addResult", "ok": false, "text": text }));
        let mut settings = match hub::validate(&input) {
            Ok(s) => s,
            Err(text) => return fail(text),
        };
        let id = state::new_id();
        settings.credential = match self.hub_credential(&input, &settings, None) {
            Ok(c) => Some(c),
            Err(text) => return fail(text),
        };
        let (config_file, config_source) = match self.resolve_config(&id, mode, source.as_deref()) {
            Ok(r) => r,
            Err(text) => return fail(text),
        };
        // The local copy lives in Fire Code's own data, one folder per codebase.
        let local = self.paths.hub_copy(&id);
        if let Err(e) = std::fs::create_dir_all(&local) {
            return fail(format!("Could not create {}: {e}", local.display()));
        }
        let name = if name.trim().is_empty() {
            settings.folders.first().and_then(|f| f.rsplit('/').next()).filter(|f| !f.is_empty()).unwrap_or(&settings.user).to_string()
        } else {
            name.trim().to_string()
        };
        self.state.projects.push(Project {
            id: id.clone(),
            name,
            path: local.to_string_lossy().to_string(),
            config_mode: mode,
            config_file,
            config_source,
            keep_awake: false,
            last_used: state::now_millis(),
            accent: None,
            chats: Vec::new(),
            first_chat_name: None,
            hub: Some(settings),
            archived: Vec::new(),
            last_chat: 0,
            fire_code: None,
        });
        self.state.save(&self.paths);
        self.push_projects(webview);
        send(webview, json!({ "type": "addResult", "ok": true, "id": id }));
        self.select(&id, webview);
    }

    /// Settings → Setup → Export: every codebase and its open chats to a file (setup.rs).
    fn export_setup(&self, include_settings: bool, window: &Window, webview: &WebView) {
        if self.state.projects.is_empty() {
            send(webview, json!({ "type": "notice", "level": "info", "text": "There are no codebases to export yet." }));
            return;
        }
        let file = setup::export(
            &self.state,
            state::now_millis(),
            |id| self.vault.label_of(id),
            |p| {
                if !include_settings {
                    return None;
                }
                let text = std::fs::read_to_string(&p.config_file).ok()?;
                serde_json::from_str::<Value>(text.trim_start_matches('\u{feff}')).ok().filter(Value::is_object)
            },
        );
        let mut file = file;
        // The agentic workspace's settings travel with their codebase (never its board): same order as the projects.
        let ids: Vec<String> = self.state.projects.iter().map(|p| p.id.clone()).collect();
        for (codebase, id) in file.codebases.iter_mut().zip(ids) {
            codebase.agentic = self.agentic_export(&id);
            let acceptance = self.state.codebase_dir(&self.paths, &id).join("acceptance");
            if acceptance.join("settings.json").is_file() {
                codebase.acceptance = serde_json::to_value(acceptance::load_settings(&acceptance)).ok();
            }
        }
        file.alert_feeds = self.feeds_export();
        let Ok(text) = serde_json::to_string_pretty(&file) else { return };
        let target = rfd::FileDialog::new()
            .set_title("Save the Fire Code setup")
            .set_file_name("fire-code-setup.json")
            .add_filter("Fire Code setup", &["json"])
            .set_parent(window)
            .save_file();
        let Some(target) = target else { return };
        match std::fs::write(&target, text) {
            Ok(()) => send(webview, json!({ "type": "notice", "level": "info", "text": format!(
                "Exported {} codebase(s) to {}. No passwords or tokens are in it: export credentials separately (Settings → Credentials) if the other computer needs them.",
                file.codebases.len(), target.display()) })),
            Err(e) => send(webview, json!({ "type": "notice", "level": "error", "text": format!("Could not write {}: {e}", target.display()) })),
        }
    }

    /// Settings → Setup → Import: reads the file and shows what it holds; nothing is added yet.
    fn choose_setup_import(&mut self, window: &Window, webview: &WebView) {
        let Some(file) = rfd::FileDialog::new()
            .set_title("Import a Fire Code setup")
            .add_filter("Fire Code setup", &["json"])
            .set_parent(window)
            .pick_file()
        else {
            return;
        };
        let parsed = std::fs::read_to_string(&file).map_err(|e| format!("Could not read {}: {e}", file.display())).and_then(|t| setup::parse(&t));
        let setup = match parsed {
            Ok(s) => s,
            Err(text) => return send(webview, json!({ "type": "notice", "level": "error", "text": text })),
        };
        let items: Vec<Value> = setup
            .codebases
            .iter()
            .map(|c| {
                let hub = c.hub.as_ref().map(|h| {
                    let found = h.credential_label.as_deref().and_then(|l| self.vault.find_label(l));
                    json!({ "url": h.url, "user": h.user, "server": h.server, "folders": h.folders, "credentialLabel": h.credential_label, "credential": found })
                });
                let added = c.hub.is_none() && self.state.projects.iter().any(|p| configs::same_path(&p.path, &c.path));
                json!({
                    "name": c.name,
                    "path": c.path,
                    "exists": c.hub.is_none() && Path::new(&c.path).is_dir(),
                    "added": added,
                    "hub": hub,
                    "chats": c.chats,
                    "hasSettings": c.settings.is_some(),
                })
            })
            .collect();
        let feeds = setup.alert_feeds.as_ref().and_then(|v| v.get("feeds")).and_then(Value::as_array).map(Vec::len).unwrap_or(0);
        self.setup_import = Some(setup);
        send(webview, json!({ "type": "setupPreview", "file": file.to_string_lossy(), "items": items, "alertFeeds": feeds }));
    }

    /// Adds the chosen codebases from the previewed setup, each with its chats under their names.
    fn import_setup(&mut self, choices: Vec<SetupChoice>, webview: &WebView) {
        let Some(setup) = self.setup_import.take() else { return };
        let mut added: Vec<String> = Vec::new();
        let mut problems: Vec<String> = Vec::new();
        let mut notes: Vec<String> = Vec::new();
        // Alert feeds and groups first: they belong to no codebase, so they come in whichever codebases are chosen.
        if let Some(feeds) = &setup.alert_feeds {
            match self.feeds_import(feeds) {
                Ok((0, 0)) => {}
                Ok((f, g)) => notes.push(format!("Added {f} alert feed(s) and {g} group(s) to the monitoring dashboard - each reads its index with an OpenSearch connection of the same id here; check them there.")),
                Err(text) => problems.push(format!("Alert feeds: {text}")),
            }
        }
        for choice in choices {
            let Some(c) = setup.codebases.get(choice.index) else { continue };
            match self.import_codebase(c, &choice) {
                Ok(id) => added.push(id),
                Err(text) => problems.push(format!("{}: {text}", c.name)),
            }
        }
        if !added.is_empty() {
            self.state.save(&self.paths);
            self.push_projects(webview);
            let first = added[0].clone();
            self.select(&first, webview);
            send(webview, json!({ "type": "select", "id": first }));
        }
        send(webview, json!({ "type": "setupImported", "added": added.len(), "problems": problems, "notes": notes }));
    }

    fn import_codebase(&mut self, c: &setup::SetupCodebase, choice: &SetupChoice) -> Result<String, String> {
        let id = state::new_id();
        let (path, hub) = match &c.hub {
            Some(h) => {
                let input = hub::HubInput {
                    url: h.url.clone(),
                    user: h.user.clone(),
                    server: h.server.clone(),
                    folders: h.folders.clone(),
                    kernel: h.kernel.clone(),
                    token: choice.token.clone(),
                    credential: choice.credential.clone(),
                };
                let mut settings = hub::validate(&input)?;
                settings.credential = Some(self.hub_credential(&input, &settings, None)?);
                let local = self.paths.hub_copy(&id);
                std::fs::create_dir_all(&local).map_err(|e| format!("Could not create {}: {e}", local.display()))?;
                (local.to_string_lossy().to_string(), Some(settings))
            }
            None => {
                let path = choice.path.as_deref().map(str::trim).filter(|p| !p.is_empty()).unwrap_or(&c.path).to_string();
                if !Path::new(&path).is_dir() {
                    return Err(format!("{path} is not a folder on this computer. Choose where the codebase is."));
                }
                if self.state.projects.iter().any(|p| configs::same_path(&p.path, &path)) {
                    return Err(format!("{path} is already in Fire Code; left as it is."));
                }
                (path, None)
            }
        };
        let (config_file, _) = self.resolve_config(&id, ConfigMode::New, None)?;
        if choice.settings {
            if let Some(settings) = &c.settings {
                let text = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
                state::write_atomic(Path::new(&config_file), &text)?;
            }
        }
        let first_chat_name = c.chats.first().filter(|n| n.as_str() != "Chat 1").cloned();
        let chats: Vec<state::Chat> = c
            .chats
            .iter()
            .skip(1)
            .enumerate()
            .map(|(i, name)| state::Chat { id: i as u32 + 2, name: name.clone(), folder: None, branch: None })
            .collect();
        let last_chat = chats.last().map(|c| c.id).unwrap_or(0);
        self.state.projects.push(Project {
            id: id.clone(),
            name: c.name.clone(),
            path,
            config_mode: ConfigMode::New,
            config_file,
            config_source: None,
            keep_awake: c.keep_awake,
            last_used: state::now_millis(),
            accent: c.accent.clone(),
            chats,
            first_chat_name,
            hub,
            archived: Vec::new(),
            last_chat,
            fire_code: None,
        });
        if let Some(agentic) = &c.agentic {
            let new_root = self.state.project(&id).map(|p| p.path.clone()).unwrap_or_default();
            self.agentic_import(&id, agentic, &c.path, &new_root);
        }
        if let Some(settings) = c.acceptance.clone().and_then(|v| serde_json::from_value::<acceptance::Settings>(v).ok()).and_then(|s| s.clean().ok()) {
            // A Python named by a path from the other computer that is not here: back to finding one.
            let mut settings = settings;
            if std::path::Path::new(&settings.python).is_absolute() && !std::path::Path::new(&settings.python).is_file() {
                settings.python.clear();
            }
            let _ = acceptance::save_settings(&self.state.codebase_dir(&self.paths, &id).join("acceptance"), &settings);
        }
        Ok(id)
    }

    fn update_hub(&mut self, id: &str, input: hub::HubInput, webview: &WebView) {
        let Some(previous) = self.state.project(id).and_then(|p| p.hub.clone()) else { return };
        let result = hub::validate(&input).and_then(|mut settings| {
            settings.credential = Some(self.hub_credential(&input, &settings, previous.credential.clone())?);
            Ok(settings)
        });
        match result {
            Ok(settings) => {
                if let Some(p) = self.state.project_mut(id) {
                    p.hub = Some(settings);
                }
                self.state.save(&self.paths);
                self.push_projects(webview);
                send(webview, json!({ "type": "notice", "level": "info", "text": "JupyterHub settings saved. The agent restarts with them." }));
                for key in self.state.chat_keys(id) {
                    if self.runtime.get(&key).map(|r| r.process.is_some()).unwrap_or(false) {
                        self.stop(&key, Phase::Stopped);
                        self.start(&key, webview);
                    }
                }
            }
            Err(text) => send(webview, json!({ "type": "notice", "level": "error", "text": text })),
        }
    }

    fn select(&mut self, id: &str, webview: &WebView) {
        if !self.state.has_chat(id) {
            return;
        }
        // Looking at it is when its counts matter most.
        self.refresh_git(Some(state::project_of(id).to_string()));
        self.active = Some(id.to_string());
        if let Some(p) = self.state.project_mut(id) {
            p.last_used = state::now_millis();
        }
        self.state.settings.last_project = Some(id.to_string());
        self.state.save(&self.paths);
        let rt = self.runtime.entry(id.to_string()).or_insert_with(Runtime::new);
        rt.unread = false;
        rt.last_activity = Instant::now();
        // You are looking at it: it sleeps on the ordinary rule now, not the schedule's.
        rt.woke_for_schedule = false;
        // A failed agent waits for Restart rather than looping on a fault the user has not seen.
        if matches!(rt.phase, Phase::Stopped | Phase::Sleeping) {
            self.start(id, webview);
        } else {
            send(webview, self.statuses());
        }
    }

    #[track_caller]
    fn start(&mut self, id: &str, webview: &WebView) {
        lifecycle_log(&self.paths, "start", id, std::panic::Location::caller(), self.active.as_deref());
        let Some(project) = self.state.project(id).cloned() else { return };
        // After a crash its session opens at once, so the turn carries on whether or not the chat is on screen.
        let eager_session = self.agentic_chat(id) || self.acceptance.fixing(id) || self.runtime.get(id).is_some_and(|rt| rt.crashed);
        let rt = self.runtime.entry(id.to_string()).or_insert_with(Runtime::new);
        if rt.process.is_some() {
            return;
        }
        rt.restarts.cancel();
        if matches!(self.script, ScriptState::Running) {
            // Shown as starting; it starts when the script has said what the environment is.
            rt.phase = Phase::Starting;
            rt.error = None;
            if !self.waiting.iter().any(|w| w == id) {
                self.waiting.push(id.to_string());
            }
            send(webview, self.statuses());
            return;
        }
        // On the shared settings file while the preparer works it out: this chat starts from its answers (prepare.rs).
        if !id.starts_with('~') && self.prepare.holds_chats() && self.state.global_config().is_some() {
            rt.phase = Phase::Starting;
            rt.error = None;
            self.prepare.hold(id);
            send(webview, self.statuses());
            return;
        }
        let workspace = self.state.chat_folder(id).unwrap_or_else(|| project.path.clone());
        if !Path::new(&workspace).is_dir() {
            rt.phase = Phase::Failed;
            rt.error = Some(if workspace != project.path {
                format!("The branch folder {workspace} no longer exists. Close this chat, or open the branch again with New chat on a branch.")
            } else {
                format!("The folder {} no longer exists. Remove it from Fire Code, or restore the folder.", project.path)
            });
            send(webview, self.statuses());
            return;
        }
        rt.generation += 1;
        // Consumed by this start: a later Restart of a run that ended normally resumes nothing.
        let resume_interrupted = std::mem::take(&mut rt.crashed);
        rt.phase = Phase::Starting;
        rt.agent = "idle".into();
        rt.error = None;
        rt.url = None;
        rt.last_activity = Instant::now();
        let script: &[(String, String)] = match &self.script {
            ScriptState::Done(done) => &done.vars,
            _ => &[],
        };
        let environment = environment::resolve(&self.state.settings.path_prefix, &self.state.settings.env, &self.vault, script);
        if !environment.problems.is_empty() && !self.env_warned {
            self.env_warned = true;
            send(webview, json!({ "type": "notice", "level": "error", "text": environment.problems.join(" ") }));
        }
        // One copy of each MCP server for the whole window, started with the first chat (keeper.rs).
        let keeper = keeper::Keeper::ensure(&mut self.mcp_keeper, &self.paths.root);
        // Fire Open Code: a fresh token per start, shared only with this host and the OpenCode it is for.
        rt.opencode_token = edition::open_code().then(opencode_app::new_token);
        let opencode_token = rt.opencode_token.clone();
        let proxy = self.proxy.clone();
        let spec = LaunchSpec {
            id: id.to_string(),
            generation: rt.generation,
            node: system::node_executable(),
            host_script: system::host_script(),
            workspace,
            data_dir: self.paths.project_dir(id),
            config_file: self.state.config_file(id),
            secrets_file: self.paths.vault_paths().secrets_file(),
            log_file: self.paths.log_file(id),
            frame_ancestor: SHELL_ORIGIN.to_string(),
            ripgrep: system::bundled_ripgrep(),
            vault_key: self.vault.key_hex(),
            credentials_file: self.vault.credentials_file().clone(),
            reach_anywhere: self.state.settings.reach_anywhere,
            fast_fs: system::fast_fs(),
            qdrant: system::bundled_qdrant(),
            env: {
                let mut vars = environment.vars;
                // The OpenCode this window runs, so the host prepares (and reads the version of) the same one.
                if edition::open_code() {
                    if let Some(program) = pty::find_opencode() {
                        vars.retain(|(name, _)| name != "FIRE_OPEN_CODE_OPENCODE");
                        vars.push(("FIRE_OPEN_CODE_OPENCODE".into(), program.to_string_lossy().into_owned()));
                    }
                }
                if let Some((pipe, token)) = keeper {
                    vars.retain(|(name, _)| name != "LIGHT_CODE_MCP_BROKER" && name != "LIGHT_CODE_MCP_BROKER_TOKEN");
                    vars.push(("LIGHT_CODE_MCP_BROKER".into(), pipe));
                    vars.push(("LIGHT_CODE_MCP_BROKER_TOKEN".into(), token));
                }
                vars
            },
            path: environment.path,
            no_schedules: state::chat_of(id).is_some(),
            resume_interrupted,
            change_ledger: self.paths.project_dir(state::project_of(id)).join("changes.jsonl"),
            mirror_dir: self.paths.mirrors(),
            codebase_dir: self.state.codebase_dir(&self.paths, id),
            approved_tools: system::shared_approvals_file(),
            jupyter_hub: match &project.hub {
                Some(settings) => {
                    let file = self.paths.project_dir(state::project_of(id)).join("jupyterhub.json");
                    let pointed = settings
                        .credential
                        .as_ref()
                        .map(|c| self.vault.point(&hub::token_slot(&project.id), c, "value"))
                        .unwrap_or(Ok(()));
                    match pointed.and_then(|()| hub::write_spec(&file, settings, &project.id)) {
                        Ok(()) => Some(file),
                        Err(text) => {
                            send(webview, json!({ "type": "notice", "level": "error", "text": format!("JupyterHub settings for {}: {text}", project.name) }));
                            None
                        }
                    }
                }
                None => None,
            },
            mention_name: state::mention_names(&self.state.projects)
                .into_iter()
                .find(|(pid, _)| *pid == project.id)
                .map(|(_, name)| name)
                .unwrap_or_default(),
            chat_label: match state::chat_of(id) {
                Some(chat) => project.chats.iter().find(|c| c.id.to_string() == chat).map(|c| c.name.clone()).unwrap_or_else(|| format!("Chat {chat}")),
                None => project.first_chat_name.clone().unwrap_or_else(|| "Chat 1".to_string()),
            },
            // Each other hub codebase's settings, written and its token slot pointed exactly as its own
            // launch does, so this codebase can browse that hub. A failure costs that one hub only.
            sibling_hubs: {
                let names = state::mention_names(&self.state.projects);
                self.state
                    .projects
                    .iter()
                    .zip(names)
                    .filter(|(p, _)| p.id != project.id)
                    .filter_map(|(p, (_, name))| {
                        let settings = p.hub.as_ref()?;
                        let file = self.paths.project_dir(&p.id).join("jupyterhub.json");
                        if let Some(credential) = &settings.credential {
                            self.vault.point(&hub::token_slot(&p.id), credential, "value").ok()?;
                        }
                        let _ = std::fs::create_dir_all(self.paths.project_dir(&p.id));
                        hub::write_spec(&file, settings, &p.id).ok()?;
                        Some((name, file))
                    })
                    .collect()
            },
            siblings: {
                let names = state::mention_names(&self.state.projects);
                self.state
                    .projects
                    .iter()
                    .zip(names)
                    .filter(|(p, _)| p.id != project.id && Path::new(&p.path).is_dir())
                    .map(|(p, (_, name))| (name, p.path.clone()))
                    .collect()
            },
            monitoring: self.monitoring.settings.enabled,
            monitor_executor: false,
            eager_session: eager_session || opencode_token.is_some(),
            extra_tool_folders: Vec::new(),
            opencode_token,
            shared_cache_dir: self.state.global_config().map(|_| self.paths.shared_cache()),
            prepare: None,
            prepare_codebases: Vec::new(),
        };
        match host::launch(spec, move |event| {
            let _ = proxy.send_event(UserEvent::Host(event));
        }) {
            Ok(process) => rt.process = Some(process),
            Err(error) => {
                rt.phase = Phase::Failed;
                rt.error = Some(error);
            }
        }
        send(webview, self.statuses());
    }

    /// Ends the codebase's whole process tree. The generation moves on first, so the exit that
    /// follows is recognised as asked-for rather than reported as a crash.
    /// Deletes a closed chat's folder - its conversations, reports and log. Only an extra chat's
    /// (`<id>~<n>`, under `projects/<id>/chats/`), never a codebase's own. In the background with
    /// retries: the agent was just stopped and Windows keeps its files locked for a moment. A folder
    /// that cannot be deleted is left; its number is never handed out again, so it is never reopened.
    /// A branch chat's folder; None for a chat working in the codebase's own folder.
    /// Another chat on a codebase - blank, or an archived one (`archived`, its number) brought back - opened on
    /// screen. `name` names a blank one ("Alert: ..." from monitoring). Its key, `<id>~<n>`.
    pub fn new_chat(&mut self, id: &str, archived: Option<u32>, name: Option<String>, webview: &WebView) -> Option<String> {
        self.new_chat_with(id, archived, name, true, webview)
    }

    /// Closes a chat tab: archived (kept in History) or deleted with its folder. The tab beside it takes its place.
    pub fn close_chat(&mut self, id: &str, archive: bool, webview: &WebView) {
        let id = id.to_string();
        let Some(chat) = state::chat_of(&id).and_then(|c| c.parse::<u32>().ok()) else { return };
        // The tab beside it takes its place, as in a browser: the one to its right, else the one to its left.
        let next = self.state.project(&id).map(|p| state::tab_after_close(p, chat)).unwrap_or_else(|| state::project_of(&id).to_string());
        self.stop(&id, Phase::Stopped);
        self.runtime.remove(&id);
        if let Some(p) = self.state.project_mut(&id) {
            if let Some(closed) = p.chats.iter().find(|c| c.id == chat).cloned() {
                p.last_chat = p.last_chat.max(chat);
                if archive {
                    p.archived.push(state::ArchivedChat { id: chat, name: closed.name, archived_at: state::now_millis(), folder: closed.folder, branch: closed.branch });
                }
            }
            p.chats.retain(|c| c.id != chat);
        }
        if !archive {
            self.delete_chat_folder(&id, webview);
        }
        if self.active.as_deref() == Some(id.as_str()) {
            self.select(&next, webview);
            send(webview, json!({ "type": "select", "id": next }));
        }
        self.state.save(&self.paths);
        self.push_projects(webview);
        send(webview, json!({ "type": "removed", "id": id }));
        send(webview, self.statuses());
    }

    /// `focus`: show it. False for a chat opened on another agent's request, which must not take over the screen.
    pub fn new_chat_with(&mut self, id: &str, archived: Option<u32>, name: Option<String>, focus: bool, webview: &WebView) -> Option<String> {
        // The chat kept ready for this codebase, if one is: it opens at once (spare.rs).
        let ready = if archived.is_none() { self.claim_spare(id) } else { None };
        let on_disk = state::chat_numbers_on_disk(&self.paths.project_dir(state::project_of(id)));
        let p = self.state.project_mut(id)?;
        let next = match archived.and_then(|n| p.archived.iter().position(|c| c.id == n)) {
            // Back from the archive under its own number, so its folder - and conversation - come with it.
            Some(at) => {
                let chat = p.archived.remove(at);
                p.chats.push(state::Chat { id: chat.id, name: chat.name, folder: chat.folder, branch: chat.branch });
                chat.id
            }
            // Blank: a number no chat has ever had, so no old folder is opened.
            None => {
                let next = ready.unwrap_or_else(|| p.next_chat_id(&on_disk));
                p.last_chat = next;
                p.chats.push(state::Chat { id: next, name: name.unwrap_or_else(|| format!("Chat {next}")), folder: None, branch: None });
                next
            }
        };
        let key = format!("{}~{}", p.id, next);
        self.state.save(&self.paths);
        if ready.is_some() {
            // Running already: said before its tab is drawn, so the page loaded for it is simply shown.
            send(webview, self.statuses());
        }
        self.push_projects(webview);
        if ready.is_some() {
            self.announce_spare(webview);
        }
        if focus {
            self.select(&key, webview);
            send(webview, json!({ "type": "select", "id": key }));
        } else {
            self.start(&key, webview);
        }
        if ready.is_some() && self.runtime.get(&key).is_some_and(|rt| rt.opencode_screen.is_some()) {
            // Said when its server came up, before this tab existed.
            send(webview, json!({ "type": "opencodeUp", "id": key }));
        }
        Some(key)
    }

    fn branch_folder(&self, key: &str) -> Option<String> {
        let p = self.state.project(key)?;
        let chat = state::chat_of(key)?;
        p.chats.iter().find(|c| c.id.to_string() == chat)?.folder.clone()
    }

    fn delete_chat_folder(&self, key: &str, _webview: &WebView) {
        if state::chat_of(key).and_then(|c| c.parse::<u32>().ok()).is_none() {
            return;
        }
        let dir = self.paths.project_dir(key);
        std::thread::spawn(move || {
            for _ in 0..40 {
                if !dir.exists() || std::fs::remove_dir_all(&dir).is_ok() {
                    return;
                }
                std::thread::sleep(std::time::Duration::from_millis(500));
            }
        });
    }

    #[track_caller]
    fn stop(&mut self, id: &str, phase: Phase) {
        lifecycle_log(&self.paths, phase.word(), id, std::panic::Location::caller(), self.active.as_deref());
        if let Some(rt) = self.runtime.get_mut(id) {
            rt.generation += 1;
            // OpenCode's terminal first: it is in the host's job, but its pseudoconsole is ours to close.
            rt.pty = None;
            opencode_app::stop_server(rt);
            rt.opencode_port = None;
            if let Some(process) = rt.process.take() {
                process.stop();
            }
            rt.phase = phase;
            rt.restarts.cancel();
            rt.url = None;
            rt.agent = "idle".into();
            rt.memory = 0;
        }
    }

    fn handle_host(&mut self, event: HostEvent, webview: &WebView) {
        match event {
            HostEvent::Monitor { id, generation, payload } => self.monitor_line(&id, generation, payload, webview),
            HostEvent::OpenCode { id, generation, payload } => self.opencode_line(&id, generation, payload, webview),
            // The executor has no page and no sidebar row: only its exit matters.
            HostEvent::Url { id, .. } if id == monitoring::EXECUTOR_ID => {}
            HostEvent::Notify { id, .. } if id == monitoring::EXECUTOR_ID => {}
            HostEvent::Exited { id, generation, tail, .. } if id == monitoring::EXECUTOR_ID => self.executor_exited(generation, &tail, webview),
            // The preparing host has no page either: only its report matters.
            HostEvent::Url { id, .. } | HostEvent::Notify { id, .. } if id == prepare::PREPARE_ID => {}
            HostEvent::Exited { id, generation, code, tail } if id == prepare::PREPARE_ID => self.prepare_exited(generation, code, &tail, webview),
            // The chat kept ready stopped: it was never shown, so nothing is said - another is tried later.
            HostEvent::Exited { id, generation, .. } if self.spare.is(&id) => {
                if self.runtime.get(&id).is_some_and(|rt| rt.generation == generation) {
                    self.drop_spare(true, webview);
                }
            }
            HostEvent::Url { id, generation, url } => {
                let Some(rt) = self.runtime.get_mut(&id) else { return };
                if rt.generation != generation {
                    return;
                }
                rt.phase = Phase::Running;
                rt.url = Some(url.clone());
                send(webview, json!({ "type": "url", "id": id, "url": url }));
                send(webview, self.statuses());
                self.flush_agent_tasks(&id);
                self.agentic_host_up(&id);
                if self.agentic_keeps_awake(&id) {
                    // The master chat is back: the board stops saying it stopped.
                    self.push_agentic(webview);
                }
            }
            HostEvent::Exited { id, generation, code, tail } => {
                // Whatever this host was asked by another agent will not be answered now; what it asked is dropped.
                self.agent_host_exited(&id, webview);
                self.acceptance_host_exited(&id);
                // An assessment it was in the middle of goes back in the agentic queue; the board says the master stopped.
                self.agentic_host_exited(&id);
                self.push_agentic(webview);
                let Some(rt) = self.runtime.get_mut(&id) else { return };
                if rt.generation != generation {
                    return;
                }
                rt.pty = None;
                opencode_app::stop_server(rt);
                rt.opencode_port = None;
                rt.process = None;
                rt.url = None;
                rt.phase = Phase::Failed;
                rt.crashed = true;
                // Kept before anything restarts it: the next start moves this run's log aside, and the
                // one after that overwrites it (reported - the crash was never in the log being read).
                let kept = host::keep_crash_log(&self.paths.log_file(&id));
                let report = host::recent_crash_report(&self.paths.project_dir(&id));
                let next = self.plan_restart(&id);
                let mut found = String::new();
                if let Some(kept) = &kept {
                    found.push_str(&format!("\nThis run's log is kept at {}", kept.display()));
                }
                if let Some(report) = &report {
                    found.push_str(&format!("\nNode wrote a crash report: {}", report.display()));
                }
                let Some(rt) = self.runtime.get_mut(&id) else { return };
                rt.error = Some(format!(
                    "The agent process stopped{}. {}{}\n{next}\n\n{}",
                    code.map(|c| format!(" (exit code {c})")).unwrap_or_default(),
                    host::describe_exit(code),
                    found,
                    tail
                ));
                send(webview, json!({ "type": "unload", "id": id }));
                send(webview, self.statuses());
                self.notify_stopped(&id, &next);
            }
            HostEvent::Notify { id, message, level, report_path } => {
                if let Some(rt) = self.runtime.get_mut(&id) {
                    if self.active.as_deref() != Some(id.as_str()) || !self.focused {
                        rt.unread = true;
                    }
                }
                let Some(title) = self.state.chat_title(&id) else { return };
                if !self.state.settings.notifications {
                    return;
                }
                let proxy = self.proxy.clone();
                let pid = id.clone();
                let report_action = report_path.map(|r| format!("report:{r}"));
                let mut buttons: Vec<(&str, &str)> = Vec::new();
                if let Some(action) = report_action.as_deref() {
                    buttons.push(("Open report", action));
                }
                let detail = if level == "warning" { Some("Warning") } else { None };
                system::notify(&title, &message, detail, &self.icon_file, &buttons, move |action| {
                    let _ = proxy.send_event(UserEvent::Toast { id: pid.clone(), action });
                });
                send(webview, self.statuses());
            }
        }
    }

    fn agent_state(&mut self, id: &str, agent: String, finished: bool, reason: Option<String>, window: &Window, webview: &WebView) {
        let away = self.active.as_deref() != Some(id) || !self.focused;
        let Some(rt) = self.runtime.get_mut(id) else { return };
        let changed = rt.agent != agent;
        let was_busy = rt.agent == "busy";
        rt.agent = agent.clone();
        rt.last_activity = Instant::now();
        // Only the three words the page may send; anything else is no reason at all.
        rt.waiting_for = if agent == "attention" {
            reason.filter(|r| matches!(r.as_str(), "approval" | "form" | "question"))
        } else {
            None
        };
        let waiting_for = rt.waiting_for.clone();
        if changed && agent == "attention" && !self.focused {
            // The taskbar button flashes until Fire Code is brought forward.
            window.request_user_attention(Some(tao::window::UserAttentionType::Informational));
        }
        if was_busy && agent != "busy" {
            // An agent just stopped working: it may have changed files.
            self.refresh_git(Some(state::project_of(id).to_string()));
        }
        let Some(rt) = self.runtime.get_mut(id) else { return };
        if away && (finished || (changed && agent == "attention")) {
            rt.unread = true;
            if self.state.settings.notifications {
                if let Some(title) = self.state.chat_title(id) {
                    let body = match (agent.as_str(), waiting_for.as_deref()) {
                        ("attention", Some("question")) => "Asked you a question and is waiting for your answer.",
                        ("attention", Some("form")) => "Waiting for you to fill in a form.",
                        ("attention", _) => "Waiting for your approval.",
                        _ => "The agent has finished.",
                    };
                    let proxy = self.proxy.clone();
                    let pid = id.to_string();
                    system::notify(&title, body, None, &self.icon_file, &[], move |action| {
                        let _ = proxy.send_event(UserEvent::Toast { id: pid.clone(), action });
                    });
                }
            }
        }
        send(webview, self.statuses());
        self.update_title(window);
    }

    /// "Fire Code — 2 waiting" in the title bar and taskbar, while any agent is waiting for you.
    fn update_title(&self, window: &Window) {
        let waiting = self.runtime.values().filter(|r| r.process.is_some() && r.agent == "attention").count();
        let alerts = self.monitor_alert_count();
        let mut parts = Vec::new();
        if waiting > 0 {
            parts.push(format!("{waiting} waiting for you"));
        }
        if alerts > 0 {
            parts.push(format!("{alerts} alert{}", if alerts == 1 { "" } else { "s" }));
        }
        window.set_title(&if parts.is_empty() { edition::name().to_string() } else { format!("{} — {}", edition::name(), parts.join(" · ")) });
    }

    fn tick(&mut self, window: &Window, webview: &WebView) {
        self.update_title(window);
        freeze::step("running the 3-second timer: monitoring (reading monitor skill folders)");
        self.monitor_tick(webview);
        freeze::step("running the 3-second timer: the agentic workspace");
        self.agentic_tick(webview);
        freeze::step("running the 3-second timer: acceptance tests");
        self.acceptance_tick(webview);
        self.prepare_tick(webview);
        freeze::step("running the 3-second timer: restarting agents that stopped");
        self.restart_tick(webview);
        freeze::step("running the 3-second timer: archiving answered agent tabs");
        self.archive_answered_agent_tabs(webview);
        self.ticks += 1;
        freeze::step("running the 3-second timer: the chat kept ready");
        self.keep_spare(webview);
        for rt in self.runtime.values_mut() {
            rt.memory = rt.process.as_ref().map(|p| p.memory()).unwrap_or(0);
        }
        // Every 30 seconds: what git says has changed in each codebase.
        if self.ticks % 10 == 5 {
            freeze::step("running the 3-second timer: git status");
            self.refresh_git(None);
        }
        // Every 15 seconds: wake a codebase whose schedule is about to come due.
        if self.ticks % 5 == 0 {
            freeze::step("running the 3-second timer: reading schedules from each codebase's settings file");
            self.wake_for_schedules(webview);
        }
        // Every 30 seconds: put idle codebases to sleep.
        if self.ticks % 10 == 0 {
            freeze::step("running the 3-second timer: putting idle codebases to sleep");
            let limit = Duration::from_secs(self.state.settings.sleep_minutes as u64 * 60);
            // An agentic workspace's master chat reads Jira: it stays up while the workspace is on.
            let ids: Vec<String> = self.runtime.keys().cloned().collect();
            let agentic_awake: Vec<String> = ids.into_iter().filter(|id| self.agentic_keeps_awake(id)).collect();
            let now = state::now_millis();
            let sleepy: Vec<String> = self
                .runtime
                .iter()
                .filter(|(id, rt)| {
                    // Woken only to run a schedule: back to sleep two idle minutes after it.
                    let idle_for = if rt.woke_for_schedule { Duration::from_secs(120) } else { limit };
                    let sleeping_allowed = rt.woke_for_schedule || self.state.settings.sleep_minutes > 0;
                    sleeping_allowed
                        && rt.phase == Phase::Running
                        && rt.agent == "idle"
                        && rt.last_activity.elapsed() >= idle_for
                        && self.active.as_deref() != Some(id.as_str())
                        && !self.spare.is(id)
                })
                .filter(|(id, _)| {
                    let Some(p) = self.state.project(id) else { return false };
                    if p.keep_awake || agentic_awake.contains(id) {
                        return false;
                    }
                    // A schedule's first chat stays up while a run is going or one is near.
                    if state::chat_of(id).is_none() {
                        if configs::schedule_running(&self.paths.project_dir(id)) {
                            return false;
                        }
                        let s = configs::schedule_state(&self.state.config_file(&p.id), &p.path);
                        if s.unreadable || s.unarmed || s.next_due.map(|d| d <= now + 10 * 60 * 1000).unwrap_or(false) {
                            return false;
                        }
                    }
                    true
                })
                .map(|(id, _)| id.clone())
                .collect();
            for id in sleepy {
                self.stop(&id, Phase::Sleeping);
                send(webview, json!({ "type": "unload", "id": id }));
            }
        }
        freeze::step("running the 3-second timer: memory and status of each codebase");
        send(webview, self.statuses());
    }

    fn update_report_roots(&self) {
        let roots = std::iter::once(self.paths.root.clone()).chain(self.state.projects.iter().map(|p| PathBuf::from(&p.path))).collect();
        if let Ok(mut current) = REPORT_ROOTS.write() {
            *current = roots;
        }
    }

    /// A report in Fire Code's viewer. One Fire Code cannot show - outside its folder, not text, too large -
    /// goes to the default app as before, so "Open report" never does nothing.
    fn show_report(&self, path: &str, webview: &WebView) {
        match reports::read(&report_roots(), path) {
            Ok((real, text)) => {
                let shown = reports::plain(&real);
                let name = real.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
                send(webview, json!({ "type": "report", "path": shown, "name": name, "text": text, "kind": reports::kind(&real) }));
            }
            Err(text) => {
                if Path::new(path).is_file() {
                    system::open_with_default_app(path);
                } else {
                    send(webview, json!({ "type": "notice", "level": "error", "text": text }));
                }
            }
        }
    }

    /// `git status` for one codebase, or all of them, in the background. Skipped while the last
    /// refresh is still running - a huge repository is then simply refreshed less often.
    fn refresh_git(&self, only: Option<String>) {
        use std::sync::atomic::Ordering;
        if self.git_busy.swap(true, Ordering::SeqCst) {
            return;
        }
        let folders: Vec<(String, String)> = self
            .state
            .projects
            .iter()
            .filter(|p| only.as_deref().map(|o| o == p.id).unwrap_or(true))
            .map(|p| (p.id.clone(), p.path.clone()))
            .collect();
        let busy = self.git_busy.clone();
        let proxy = self.proxy.clone();
        std::thread::spawn(move || {
            let results = folders.into_iter().map(|(id, path)| (id, git::status(&path))).collect();
            busy.store(false, Ordering::SeqCst);
            let _ = proxy.send_event(UserEvent::Git(results));
        });
    }

    /// Commit and push (with a message) or pull, for a codebase's own buttons. In the background:
    /// a push can take as long as the network does, and the window must not stop answering.
    fn git_action(&self, id: &str, message: Option<String>) {
        let Some(project) = self.state.project(id) else { return };
        let folder = project.path.clone();
        let id = state::project_of(id).to_string();
        let proxy = self.proxy.clone();
        std::thread::spawn(move || {
            let result = match message {
                Some(message) => git::commit_and_push(&folder, &message),
                None => git::pull(&folder),
            };
            let (ok, text) = match result {
                Ok(text) => (true, text),
                Err(text) => (false, text),
            };
            let _ = proxy.send_event(UserEvent::GitDone { id, ok, text });
        });
    }

    fn git_message(&self) -> Value {
        json!({ "type": "git", "git": self.git })
    }

    /// Runs the startup script in the background, if one is set. Agents wait for it (see start).
    fn run_startup_script(&mut self) {
        let Some(script) = self.state.settings.startup_script.clone() else {
            self.script = ScriptState::None;
            return;
        };
        self.script = ScriptState::Running;
        let proxy = self.proxy.clone();
        std::thread::spawn(move || {
            let _ = proxy.send_event(UserEvent::ScriptDone(environment::run_script(&script)));
        });
    }

    fn script_done(&mut self, result: Result<environment::ScriptEnv, String>, webview: &WebView) {
        match result {
            Ok(done) => {
                if done.exit_code != 0 {
                    send(
                        webview,
                        json!({ "type": "notice", "level": "error", "text": format!(
                            "The startup script ended with exit code {}. What it set is still applied.\n{}",
                            done.exit_code, done.output_tail
                        ) }),
                    );
                }
                self.script = ScriptState::Done(done);
            }
            Err(text) => {
                send(webview, json!({ "type": "notice", "level": "error", "text": format!("{text}\nAgents start without it.") }));
                self.script = ScriptState::Failed(text);
            }
        }
        send(webview, self.script_status());
        self.prepare_after_script(webview);
        let running = self.runtime.values().filter(|r| r.process.is_some()).count();
        for key in std::mem::take(&mut self.waiting) {
            if self.runtime.get(&key).map(|r| r.process.is_none() && r.phase == Phase::Starting).unwrap_or(false) {
                self.start(&key, webview);
            }
        }
        if running > 0 {
            send(webview, json!({ "type": "scriptRanWithAgents", "running": running }));
        }
    }

    /// For the page: names only, never values - a script may set a token.
    fn script_status(&self) -> Value {
        let script = self.state.settings.startup_script.clone();
        match &self.script {
            ScriptState::None => json!({ "type": "scriptStatus", "state": "none", "script": script }),
            ScriptState::Running => json!({ "type": "scriptStatus", "state": "running", "script": script }),
            ScriptState::Failed(text) => json!({ "type": "scriptStatus", "state": "failed", "script": script, "detail": text }),
            ScriptState::Done(done) => {
                let names: Vec<&str> = done.vars.iter().map(|(k, _)| k.as_str()).filter(|k| !k.eq_ignore_ascii_case("PATH")).collect();
                let path_changed = done.vars.iter().any(|(k, _)| k.eq_ignore_ascii_case("PATH"));
                json!({
                    "type": "scriptStatus", "state": "done", "script": script, "names": names,
                    "pathChanged": path_changed, "exitCode": done.exit_code, "output": done.output_tail,
                })
            }
        }
    }

    /// Fire Code's own schedule timer. A codebase holding a schedule no longer has to stay awake all day
    /// to run it: Fire Code reads when each is due and starts that codebase's first chat a minute before,
    /// whether it was asleep or never started this session. The host then runs the job exactly as
    /// it always has, including one missed while the PC slept (it is overdue, so due at once).
    fn wake_for_schedules(&mut self, webview: &WebView) {
        // Fire Open Code leaves Light Code's schedules to Fire Code (which shares the codebases): waking every codebase
        // that has one started them all at launch. A codebase that is open still runs its schedules.
        if edition::open_code() {
            return;
        }
        let now = state::now_millis();
        let due: Vec<(String, Option<u64>)> = self
            .state
            .projects
            .iter()
            .filter(|p| Path::new(&p.path).is_dir())
            .filter_map(|p| {
                let s = configs::schedule_state(&self.state.config_file(&p.id), &p.path);
                let wanted = s.unarmed || s.next_due.map(|d| d <= now + 60 * 1000).unwrap_or(false);
                wanted.then(|| (p.id.clone(), if s.unarmed { None } else { s.next_due }))
            })
            .collect();
        for (id, next_due) in due {
            let rt = self.runtime.entry(id.clone()).or_insert_with(Runtime::new);
            if rt.process.is_some() || rt.phase == Phase::Failed {
                continue;
            }
            if !schedule_wake_due(rt.schedule_wake, next_due) {
                continue;
            }
            rt.schedule_wake = Some((Instant::now(), next_due));
            rt.woke_for_schedule = true;
            self.start(&id, webview);
        }
    }

    /// The codebase last open, at once; the next two most recent shortly after, so they are ready
    /// before they are clicked without competing with the first for the disk.
    fn start_on_launch(&mut self) {
        if self.launched {
            return;
        }
        self.launched = true;
        let first = self.state.settings.last_project.clone().filter(|id| self.state.has_chat(id));
        if let Some(id) = &first {
            let _ = self.proxy.send_event(UserEvent::Select(id.clone()));
        }
        // Fire Open Code starts a codebase only when it is opened: each one is an OpenCode as well as a host.
        if !self.state.settings.start_at_launch || edition::open_code() {
            return;
        }
        let mut recent: Vec<&Project> = self.state.projects.iter().filter(|p| Some(&p.id) != first.as_ref()).collect();
        recent.sort_by(|a, b| b.last_used.cmp(&a.last_used));
        for (n, p) in recent.into_iter().take(2).enumerate() {
            let proxy = self.proxy.clone();
            let id = p.id.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(1500 + 1000 * n as u64));
                let _ = proxy.send_event(UserEvent::StartLater(id));
            });
        }
    }

    fn export_source(&self, window: &Window, webview: &WebView) {
        let Some(archive) = system::source_archive() else {
            send(webview, json!({ "type": "notice", "level": "error", "text": "This build carries no source archive. Packaged builds of Fire Code include one." }));
            return;
        };
        let target = rfd::FileDialog::new()
            .set_title("Save the Light Code source")
            .set_file_name(format!("light-code-source-{VERSION}.zip"))
            .add_filter("Zip archive", &["zip"])
            .set_parent(window)
            .save_file();
        let Some(target) = target else { return };
        match std::fs::copy(&archive, &target) {
            Ok(_) => {
                send(webview, json!({ "type": "notice", "level": "info", "text": format!("Source saved to {}. Extract it to a short path and open START_HERE.md.", target.display()) }));
            }
            Err(error) => send(webview, json!({ "type": "notice", "level": "error", "text": format!("Could not save to {}: {error}", target.display()) })),
        }
    }

    fn remember_window(&mut self, window: &Window) {
        if window.is_minimized() {
            return;
        }
        let maximized = window.is_maximized();
        let previous = self.state.settings.window.clone();
        let bounds = if maximized {
            // Keep the restored size, so un-maximizing next time lands where it was.
            previous.map(|mut b| {
                b.maximized = true;
                b
            })
        } else {
            let size = window.inner_size();
            let position = window.outer_position().unwrap_or(PhysicalPosition::new(0, 0));
            Some(state::WindowBounds { x: position.x, y: position.y, width: size.width, height: size.height, maximized: false })
        };
        if bounds.is_some() {
            self.state.settings.window = bounds;
        }
    }
}

#[cfg(test)]
mod command_tests {
    use super::*;

    /// The page sees a codebase only through `project_views`, which is written out field by field - so a
    /// field added to `Project` reaches the page only if it is added there too. `first_chat_name` was not:
    /// renaming the first chat was saved and never shown. Every saved field must be sent, or listed here.
    #[test]
    fn every_saved_codebase_field_reaches_the_page() {
        let main = include_str!("main.rs");
        let start = main.find("fn project_views").unwrap();
        let body = &main[start..start + main[start..].find("fn push_projects").unwrap()];
        let state = include_str!("state.rs");
        let s = state.find("pub struct Project {").unwrap();
        let fields = &state[s..s + state[s..].find("\n}").unwrap()];
        // Not for the page: when it was last opened is Rust's own bookkeeping.
        // `last_chat`: the highest chat number handed out, so none is reused - Rust's too.
        let not_sent = ["last_used", "last_chat"];
        for line in fields.lines().map(str::trim).filter(|l| l.starts_with("pub ") && !l.contains("struct ")) {
            let name = line.trim_start_matches("pub ").split(':').next().unwrap();
            if not_sent.contains(&name) {
                continue;
            }
            let camel: String = name
                .split('_')
                .enumerate()
                .map(|(i, part)| if i == 0 { part.to_string() } else { part[..1].to_uppercase() + &part[1..] })
                .collect();
            assert!(body.contains(&format!("\"{camel}\"")), "Project.{name} is saved but never sent to the page as \"{camel}\"");
        }
    }

    /// The page sends camelCase; a struct variant's fields are not renamed by the enum's own
    /// `rename_all`, so each multi-word variant carries its own. A mismatch is a save that does nothing.
    #[test]
    fn the_environment_page_is_understood() {
        let body = r#"{"cmd":"saveEnvironment","pathPrefix":["C:\\tools"],"env":[{"name":"A","value":"1"},{"name":"T","credential":"c1#value"}]}"#;
        match serde_json::from_str::<Command>(body) {
            Ok(Command::SaveEnvironment { path_prefix, env, .. }) => {
                assert_eq!(path_prefix, vec![r"C:\tools".to_string()]);
                assert_eq!(env[1].credential.as_deref(), Some("c1#value"));
            }
            _ => panic!("saveEnvironment was not understood"),
        }
        assert!(matches!(serde_json::from_str::<Command>(r#"{"cmd":"checkFolders","pathPrefix":[]}"#), Ok(Command::CheckFolders { .. })));
        assert!(matches!(serde_json::from_str::<Command>(r#"{"cmd":"pickEnvFolder","index":2}"#), Ok(Command::PickEnvFolder { index: 2 })));
        assert!(matches!(serde_json::from_str::<Command>(r#"{"cmd":"restartAll"}"#), Ok(Command::RestartAll)));
    }
}

/// The user's Downloads folder, where a Save dialog starts: where people look for a saved file.
fn dirs_downloads() -> Option<std::path::PathBuf> {
    let home = std::env::var_os("USERPROFILE")?;
    let downloads = std::path::Path::new(&home).join("Downloads");
    downloads.is_dir().then_some(downloads)
}

/// Whether to wake a codebase for a schedule again: always for a different schedule state, and for the same one only
/// after half an hour - the host was woken for it and left it as it was, so waking it every 15 seconds changes nothing.
fn schedule_wake_due(last: Option<(Instant, Option<u64>)>, next_due: Option<u64>) -> bool {
    match last {
        Some((at, seen)) if seen == next_due => at.elapsed() >= Duration::from_secs(30 * 60),
        _ => true,
    }
}

#[cfg(test)]
mod schedule_wake_tests {
    use super::*;

    #[test]
    fn the_same_unchanged_schedule_does_not_wake_a_codebase_again_for_half_an_hour() {
        assert!(schedule_wake_due(None, None));
        let just_now = Some((Instant::now(), Some(1_000)));
        assert!(!schedule_wake_due(just_now, Some(1_000)));
        // A new time is a new reason to wake.
        assert!(schedule_wake_due(just_now, Some(2_000)));
        assert!(!schedule_wake_due(Some((Instant::now(), None)), None));
        if let Some(long_ago) = Instant::now().checked_sub(Duration::from_secs(31 * 60)) {
            assert!(schedule_wake_due(Some((long_ago, None)), None));
        }
    }
}

/// One line per agent start or stop in `<data>/lifecycle.log`, naming the line of code that asked for it, so a report of
/// codebases waking or sleeping together says why. Kept under 1 MB by starting over.
fn lifecycle_log(paths: &state::Paths, what: &str, id: &str, at: &std::panic::Location<'_>, active: Option<&str>) {
    use std::io::Write;
    let file = paths.root.join("lifecycle.log");
    if std::fs::metadata(&file).map(|m| m.len() > 1_000_000).unwrap_or(false) {
        let _ = std::fs::remove_file(&file);
    }
    if let Ok(mut out) = std::fs::OpenOptions::new().create(true).append(true).open(&file) {
        let _ = writeln!(out, "{} {what} {id} ({}:{}; on screen: {})", state::now_millis(), at.file(), at.line(), active.unwrap_or("-"));
    }
}

#[cfg(test)]
mod strategy_window_tests {
    use super::*;

    #[test]
    fn only_a_chat_hosts_own_loopback_origin_is_read() {
        assert_eq!(loopback_origin("http://127.0.0.1:5123/?view=strategy#t=x"), Some("http://127.0.0.1:5123"));
        assert_eq!(loopback_origin("http://127.0.0.1:5123"), Some("http://127.0.0.1:5123"));
        assert_eq!(loopback_origin("http://127.0.0.1:/x"), None);
        assert_eq!(loopback_origin("http://127.0.0.10:80/"), None);
        assert_eq!(loopback_origin("https://127.0.0.1:5123/"), None);
        assert_eq!(loopback_origin("http://example.com/"), None);
    }

    #[test]
    fn the_window_address_carries_mode_and_accent_before_the_one_time_link() {
        let url = strategy_window_url("http://127.0.0.1:5123/?view=strategy#t=abc", "dark", "#3b5cf6").unwrap();
        assert!(url.starts_with("http://127.0.0.1:5123/?view=strategy&scheme=dark&accent=%233b5cf6"));
        assert!(url.ends_with("#t=abc"));
        // "system" leaves the page to follow Windows; a malformed accent is left out.
        let plain = strategy_window_url("http://127.0.0.1:5123/?view=strategy#t=abc", "system", "red").unwrap();
        assert!(!plain.contains("scheme=") && !plain.contains("accent="));
    }

    #[test]
    fn anything_but_the_strategy_link_is_refused() {
        assert!(strategy_window_url("http://127.0.0.1:5123/#t=abc", "dark", "#000000").is_none());
        assert!(strategy_window_url("http://127.0.0.1:5123/?view=strategy", "dark", "#000000").is_none());
        assert!(strategy_window_url("http://evil.test/?view=strategy#t=abc", "dark", "#000000").is_none());
    }
}
