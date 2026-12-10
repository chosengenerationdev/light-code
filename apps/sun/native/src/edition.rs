//! Which app this binary is running as: Fire Code, or Fire Open Code (docs/fire-open-code.md).
//!
//! One binary, two names. Installed as `fire-open-code.exe` (or started with `FIRE_OPEN_CODE=1`), every chat is the
//! user's own OpenCode in a terminal tab, with Light Code's tools behind it; otherwise it is Fire Code. The two never
//! share a data folder, a single-instance lock, a notification identity or a window title, so both may run at once.

use std::sync::OnceLock;

/// True when this process is Fire Open Code.
pub fn open_code() -> bool {
    static OPEN: OnceLock<bool> = OnceLock::new();
    *OPEN.get_or_init(|| {
        if let Some(flag) = std::env::var_os("FIRE_OPEN_CODE") {
            return flag == "1";
        }
        std::env::current_exe()
            .ok()
            .and_then(|exe| exe.file_stem().map(|s| s.to_string_lossy().to_lowercase()))
            // `fire-opencode` is the command's name since 0.3.0; `fire-open-code` is what 0.1-0.2 installed.
            .is_some_and(|stem| stem == "fire-opencode" || stem == "fire-open-code")
    })
}

/// The OpenCode program chosen in Settings > OpenCode, when one is (a program, npm's launcher, or its folder).
/// Read by `pty::find_opencode` before `FIRE_OPEN_CODE_OPENCODE` and PATH.
pub fn opencode_program() -> Option<std::path::PathBuf> {
    OPENCODE_PROGRAM.get_or_init(|| std::sync::Mutex::new(None)).lock().ok().and_then(|chosen| chosen.clone())
}

pub fn set_opencode_program(program: Option<std::path::PathBuf>) {
    if let Ok(mut chosen) = OPENCODE_PROGRAM.get_or_init(|| std::sync::Mutex::new(None)).lock() {
        *chosen = program;
    }
}

static OPENCODE_PROGRAM: OnceLock<std::sync::Mutex<Option<std::path::PathBuf>>> = OnceLock::new();

/// The name people see: window title, notifications, dialogs.
pub fn name() -> &'static str {
    if open_code() {
        "Fire Open Code"
    } else {
        "Fire Code"
    }
}

/// The data folder's name under `%LOCALAPPDATA%`.
pub fn folder() -> &'static str {
    if open_code() {
        "fire-open-code"
    } else {
        "fire-code"
    }
}

/// The variable that moves the data folder (tests, a second profile).
pub fn home_variable() -> &'static str {
    if open_code() {
        "FIRE_OPEN_CODE_HOME"
    } else {
        "FIRE_CODE_HOME"
    }
}

/// Windows' identity for notifications and the taskbar.
pub fn app_id() -> &'static str {
    if open_code() {
        "ChosenGeneration.FireOpenCode"
    } else {
        "ChosenGeneration.FireCode"
    }
}

/// The npm package that installs it, for "reinstall" advice.
pub fn package() -> &'static str {
    if open_code() {
        "@chosengeneration/fire-open-code"
    } else {
        "@chosengeneration/fire-code"
    }
}

/// Fire Code's data folder, when this is Fire Open Code and Fire Code is set up for this Windows user (its vault key
/// exists). Fire Open Code then uses Fire Code's vault (saved keys and credentials), its bucket copies and, for
/// codebases taken from Fire Code, the same settings file and codebase folder - so skills, Python tools, their
/// approvals, the venv, instructions and memory are the same ones, not copies. Same user, same machine: the vault key
/// is DPAPI-protected for this user either way. `FIRE_OPEN_CODE_OWN_VAULT=1` keeps them apart; a moved data folder
/// (`FIRE_OPEN_CODE_HOME`, tests) shares only with a Fire Code named by `FIRE_CODE_HOME`.
pub fn fire_code_root() -> Option<std::path::PathBuf> {
    if !open_code() || std::env::var_os("FIRE_OPEN_CODE_OWN_VAULT").is_some_and(|v| v == "1") {
        return None;
    }
    let root = match std::env::var_os("FIRE_CODE_HOME") {
        Some(home) => std::path::PathBuf::from(home),
        None if std::env::var_os("FIRE_OPEN_CODE_HOME").is_some() => return None,
        None => std::path::PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("fire-code"),
    };
    root.join("vault.key").is_file().then_some(root)
}
