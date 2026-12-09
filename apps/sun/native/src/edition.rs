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
            .is_some_and(|stem| stem == "fire-open-code")
    })
}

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
