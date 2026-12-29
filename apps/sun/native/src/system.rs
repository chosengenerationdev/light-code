//! The Windows pieces: notifications under Fire Code's own name, the user's accent colour, and handing
//! paths to Explorer, VS Code or the default app.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::os::windows::process::CommandExt;
use tauri_winrt_notification::{Duration, Toast};
use winreg::enums::HKEY_CURRENT_USER;
use winreg::RegKey;

pub fn app_id() -> &'static str { crate::edition::app_id() }
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Lets Windows show notifications as "Fire Code" with its icon.
///
/// An npm-installed program has no Start-menu shortcut to carry an identity, and without one a toast
/// is either refused or shown as coming from PowerShell. Registering the id under the user's own
/// classes is the documented route for an unpackaged desktop app and needs no administrator.
pub fn register_app_identity(icon: &Path) {
    if let Ok((key, _)) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(format!("Software\\Classes\\AppUserModelId\\{}", app_id())) {
        let _ = key.set_value("DisplayName", &crate::edition::name());
        let _ = key.set_value("IconUri", &icon.to_string_lossy().to_string());
        let _ = key.set_value("IconBackgroundColor", &"00000000");
    }
    let wide: Vec<u16> = app_id().encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        windows_sys::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID(wide.as_ptr());
    }
}

/// A notification naming the codebase. `on_click` receives the button's action, or `None` for a
/// click on the notification itself.
pub fn notify(
    title: &str,
    body: &str,
    detail: Option<&str>,
    icon: &Path,
    buttons: &[(&str, &str)],
    on_click: impl Fn(Option<String>) + Send + 'static,
) {
    let mut toast = Toast::new(app_id()).title(title).text1(body).duration(Duration::Short);
    if let Some(detail) = detail {
        toast = toast.text2(detail);
    }
    if icon.is_file() {
        toast = toast.icon(icon, tauri_winrt_notification::IconCrop::Square, crate::edition::name());
    }
    for (label, action) in buttons {
        toast = toast.add_button(label, action);
    }
    let toast = toast.on_activated(move |action| {
        on_click(action);
        Ok(())
    });
    // A notification that fails to show is not worth failing anything else for: the sidebar already
    // shows the same state.
    let _ = toast.show();
}

/// How hard a monitoring notification tries to get attention (`monitor::Mode`, past "off" and "dashboard").
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum ToastStyle {
    /// No sound.
    Silent,
    /// The usual sound, gone after a few seconds.
    Normal,
    /// Stays on screen until dismissed, with the reminder sound.
    Urgent,
    /// Stays on screen with a looping alarm until dismissed.
    Alarm,
}

/// Text a notification can hold. Alert text comes from other systems: one character XML forbids would have made Windows
/// refuse the whole notification, and there is room for a few lines only.
fn toast_text(text: &str) -> String {
    let clean: String = text.chars().map(|c| if c.is_control() || matches!(c, '\u{FFFE}' | '\u{FFFF}') { ' ' } else { c }).collect();
    let mut out: String = clean.chars().take(300).collect();
    if clean.chars().count() > 300 {
        out.push('…');
    }
    out
}

/// Why Windows would show none of our notifications, when its settings say so: all of them off, or ours.
pub fn notifications_blocked() -> Option<String> {
    let off = |path: &str, value: &str| RegKey::predef(HKEY_CURRENT_USER).open_subkey(path).and_then(|k| k.get_value::<u32, _>(value)).map(|v| v == 0).unwrap_or(false);
    if off("Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications", "ToastEnabled") {
        return Some("Notifications are turned off in Windows. Turn them on in Windows Settings → System → Notifications.".into());
    }
    if off(&format!("Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\{}", app_id()), "Enabled") {
        return Some(format!("Notifications from {0} are turned off in Windows. Turn on {0} in Windows Settings → System → Notifications.", crate::edition::name()));
    }
    None
}

/// A monitoring notification: `notify` with a style. Buttons carry their action back to `on_click`.
pub fn notify_styled(
    title: &str,
    body: &str,
    detail: Option<&str>,
    icon: &Path,
    buttons: &[(&str, &str)],
    style: ToastStyle,
    on_click: impl Fn(Option<String>) + Send + 'static,
) -> Result<(), String> {
    use tauri_winrt_notification::{LoopableSound, Scenario, Sound};
    let mut toast = Toast::new(app_id()).title(&toast_text(title)).text1(&toast_text(body));
    toast = match style {
        ToastStyle::Silent => toast.duration(Duration::Short).sound(None),
        ToastStyle::Normal => toast.duration(Duration::Short),
        ToastStyle::Urgent => toast.duration(Duration::Long).scenario(Scenario::Reminder).sound(Some(Sound::Reminder)),
        ToastStyle::Alarm => toast.duration(Duration::Long).scenario(Scenario::Alarm).sound(Some(Sound::Loop(LoopableSound::Alarm))),
    };
    if let Some(detail) = detail {
        toast = toast.text2(&toast_text(detail));
    }
    if icon.is_file() {
        toast = toast.icon(icon, tauri_winrt_notification::IconCrop::Square, crate::edition::name());
    }
    for (label, action) in buttons {
        toast = toast.add_button(label, action);
    }
    let toast = toast.on_activated(move |action| {
        on_click(action);
        Ok(())
    });
    toast.show().map_err(|error| error.to_string())
}

/// The user's personal skills, shared with the VS Code extension and the Node host
/// (core's `personalLibraryDir`): where an "only me" monitor is kept.
pub fn personal_skills_dir() -> PathBuf {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(std::env::var_os("USERPROFILE").unwrap_or_default()).join("AppData").join("Local"));
    base.join("light-code").join("personal").join("skills")
}

/// The Windows accent colour as `#rrggbb`, read where Windows keeps it.
pub fn accent_colour() -> Option<String> {
    let key = RegKey::predef(HKEY_CURRENT_USER).open_subkey("Software\\Microsoft\\Windows\\DWM").ok()?;
    let value: u32 = key.get_value("AccentColor").ok()?;
    // Stored as 0xAABBGGRR.
    let (r, g, b) = (value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff);
    Some(format!("#{r:02x}{g:02x}{b:02x}"))
}

pub fn open_in_explorer(path: &str) {
    let _ = Command::new("explorer.exe").arg(path).spawn();
}

/// Opens with whatever Windows associates with the file - a report in the Markdown viewer, a log in
/// Notepad. Through `rundll32` so no shell parses the path.
pub fn open_with_default_app(path: &str) {
    let _ = Command::new("rundll32.exe").arg("url.dll,FileProtocolHandler").arg(path).spawn();
}

/// VS Code's `code` is a `.cmd` shim, which only a shell can run. The folder is one the user picked
/// in a dialog, never model text, and is passed as its own quoted argument.
pub fn open_in_vscode(path: &str) -> bool {
    Command::new("cmd.exe")
        .arg("/d")
        .arg("/c")
        .arg("code")
        .arg(path)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .is_ok()
}

/// A file in VS Code at a line (`code -g file:line`). The caller refuses names cmd would read as syntax.
pub fn open_in_vscode_at(path: &str, line: u64) -> bool {
    Command::new("cmd.exe")
        .arg("/d")
        .arg("/c")
        .arg("code")
        .arg("-g")
        .arg(format!("{path}:{line}"))
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .is_ok()
}

/// Node: the one npm used to install Fire Code when the launcher says so, otherwise whatever is on PATH.
/**
 * Windows' own region (Settings → Time & language → Region), as its two-letter code - "HK" on a Hong Kong machine.
 * Used to name the time zone: Windows' "China Standard Time" is Hong Kong's zone as well as Beijing's, and the browser
 * reports it as Asia/Shanghai, which reads as CST (reported: "it shows CST where it is supposed to show HKT").
 */
pub fn home_region() -> Option<String> {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetUserDefaultGeoName(name: *mut u16, len: i32) -> i32;
    }
    let mut buffer = [0u16; 16];
    // SAFETY: the length passed is the buffer's own, and Windows writes at most that many characters with the terminator.
    let n = unsafe { GetUserDefaultGeoName(buffer.as_mut_ptr(), buffer.len() as i32) };
    if n <= 1 {
        return None;
    }
    let code = String::from_utf16_lossy(&buffer[..(n as usize - 1)]);
    (code.len() == 2 && code.chars().all(|c| c.is_ascii_alphabetic())).then(|| code.to_ascii_uppercase())
}

pub fn node_executable() -> PathBuf {
    std::env::var_os("FIRE_CODE_NODE").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("node.exe"))
}

/// The Light Code host bundled beside the exe, or a development build of it.
pub fn host_script() -> PathBuf {
    if let Some(explicit) = std::env::var_os("FIRE_CODE_HOST") {
        return PathBuf::from(explicit);
    }
    let exe_dir = std::env::current_exe().ok().and_then(|p| p.parent().map(Path::to_path_buf)).unwrap_or_default();
    let packaged = exe_dir.join("host").join("light-code.cjs");
    if packaged.is_file() {
        return packaged;
    }
    // `cargo run` from apps/sun/native: target/<profile>/ -> apps/host/dist/cli.cjs
    exe_dir.join("..").join("..").join("..").join("..").join("host").join("dist").join("cli.cjs")
}

/// fire-fs.exe, the parallel file helper, packed beside the exe (or built beside it in development).
pub fn fast_fs() -> Option<PathBuf> {
    let helper = std::env::current_exe().ok()?.parent()?.join("fire-fs.exe");
    helper.is_file().then_some(helper)
}

/// Writes `helper.json` in the data folder: where this install's fire-fs.exe is, and its version.
///
/// The Light Code VS Code extension and a plain Node host read it to use the Rust tools when Fire Code
/// is installed, rather than shipping their own copy (asked for: "if fire-code is installed, light
/// code uses the tools of fire-code by default"). npm's global folder differs between machines, so the
/// one thing that knows where the helper is says so. Rewritten on every start, so an update or a move
/// is picked up; written atomically, because the extension may read it at any moment.
pub fn record_helper(data_dir: &std::path::Path) {
    let Some(helper) = fast_fs() else { return };
    // qdrant.exe too, so VS Code and the Node host use Fire Code's instead of shipping their own (asked for).
    let mut record = serde_json::json!({ "fireFs": helper, "version": env!("CARGO_PKG_VERSION") });
    if let Some(qdrant) = bundled_qdrant() {
        record["qdrant"] = serde_json::json!(qdrant);
    }
    let target = data_dir.join("helper.json");
    let temp = data_dir.join("helper.json.tmp");
    if std::fs::write(&temp, record.to_string()).is_ok() {
        let _ = std::fs::rename(&temp, &target);
    }
}

/// Qdrant, packed by the build in `qdrant\qdrant.exe` beside the exe (with its Apache-2.0 LICENSE).
pub fn bundled_qdrant() -> Option<PathBuf> {
    let qdrant = std::env::current_exe().ok()?.parent()?.join("qdrant").join("qdrant.exe");
    qdrant.is_file().then_some(qdrant)
}

/// rg.exe packed beside the exe by the build.
pub fn bundled_ripgrep() -> Option<PathBuf> {
    let rg = std::env::current_exe().ok()?.parent()?.join("rg.exe");
    rg.is_file().then_some(rg)
}

/// The source archive built with the package (CLAUDE.md §12w), or `None` in a development build.
pub fn source_archive() -> Option<PathBuf> {
    let exe_dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    [exe_dir.join("source.zip"), exe_dir.join("..").join("..").join("..").join("..").join("vscode").join("dist").join("source.zip")]
        .into_iter()
        .find(|p| p.is_file())
}

/// True when another Fire Code is already running for this user; that window is brought forward.
///
/// Two Suns would each start an agent for the same codebase - two hosts writing one task history
/// and one config - so the second launch hands over to the first instead. A named mutex is the
/// Windows way to ask; it disappears with the process, so a crash never leaves Fire Code unable to start.
pub fn hand_over_to_running_instance(home: &Path) -> bool {
    use windows_sys::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS};
    use windows_sys::Win32::System::Threading::CreateMutexW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{FindWindowW, IsIconic, SetForegroundWindow, ShowWindow, SW_RESTORE};
    // Per data folder: a second Fire Code with its own FIRE_CODE_HOME (a test, a second profile)
    // shares nothing with the first and may run beside it.
    let name = instance_name(home);
    unsafe {
        // Deliberately never closed: it must live exactly as long as this process.
        let mutex = CreateMutexW(std::ptr::null(), 0, name.as_ptr());
        if mutex.is_null() || GetLastError() != ERROR_ALREADY_EXISTS {
            return false;
        }
        let title: Vec<u16> = crate::edition::name().encode_utf16().chain(std::iter::once(0)).collect();
        let window = FindWindowW(std::ptr::null(), title.as_ptr());
        if !window.is_null() {
            if IsIconic(window) != 0 {
                ShowWindow(window, SW_RESTORE);
            }
            SetForegroundWindow(window);
        }
        true
    }
}

/// The single-instance name for a data folder (`hand_over_to_running_instance`).
fn instance_name(home: &Path) -> Vec<u16> {
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in home.to_string_lossy().to_lowercase().bytes() {
        hash = (hash ^ byte as u64).wrapping_mul(0x100000001b3);
    }
    format!("Local\\FireCode.{hash:016x}").encode_utf16().chain(std::iter::once(0)).collect()
}

/// True while a Fire Code (or Fire Open Code) is running on that data folder - asked of its single-instance mutex,
/// which goes with its process.
pub fn instance_running(home: &Path) -> bool {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{OpenMutexW, SYNCHRONIZATION_SYNCHRONIZE};
    let name = instance_name(home);
    unsafe {
        let handle = OpenMutexW(SYNCHRONIZATION_SYNCHRONIZE, 0, name.as_ptr());
        if handle.is_null() {
            return false;
        }
        CloseHandle(handle);
        true
    }
}

/// A plain error box, for failures that happen before there is a window to show them in.
pub fn fatal(message: &str) -> ! {
    rfd::MessageDialog::new()
        .set_title(crate::edition::name())
        .set_description(message)
        .set_level(rfd::MessageLevel::Error)
        .show();
    std::process::exit(1)
}

/// Standard base64, for the icon pixels the page sends. Small enough not to be worth a crate.
pub fn base64_decode(text: &str) -> Option<Vec<u8>> {
    let value = |c: u8| -> Option<u32> {
        Some(match c {
            b'A'..=b'Z' => (c - b'A') as u32,
            b'a'..=b'z' => (c - b'a' + 26) as u32,
            b'0'..=b'9' => (c - b'0' + 52) as u32,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        })
    };
    let bytes: Vec<u8> = text.bytes().filter(|b| !b.is_ascii_whitespace() && *b != b'=').collect();
    let mut out = Vec::with_capacity(bytes.len() * 3 / 4);
    for chunk in bytes.chunks(4) {
        let mut n = 0u32;
        for (i, &c) in chunk.iter().enumerate() {
            n |= value(c)? << (18 - 6 * i);
        }
        out.push((n >> 16) as u8);
        if chunk.len() > 2 {
            out.push((n >> 8) as u8);
        }
        if chunk.len() > 3 {
            out.push(n as u8);
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    #[test]
    fn decodes_base64() {
        assert_eq!(super::base64_decode("aGVsbG8=").as_deref(), Some(&b"hello"[..]));
        assert_eq!(super::base64_decode("AAEC/w==").as_deref(), Some(&[0u8, 1, 2, 255][..]));
        assert_eq!(super::base64_decode("**"), None);
    }

    // Fire Open Code leaves notifying and the monitoring agent to Fire Code while Fire Code is open on the same setup.
    #[test]
    fn a_running_instance_is_seen_by_its_data_folder_and_no_other() {
        let home = std::env::temp_dir().join(format!("fire-instance-{}", std::process::id()));
        let other = std::env::temp_dir().join(format!("fire-instance-other-{}", std::process::id()));
        assert!(!super::instance_running(&home));
        // The first instance takes the name (and is not handed over to anything).
        assert!(!super::hand_over_to_running_instance(&home));
        assert!(super::instance_running(&home));
        // Case does not matter on Windows, as for the folder itself.
        assert!(super::instance_running(std::path::Path::new(&home.to_string_lossy().to_uppercase())));
        assert!(!super::instance_running(&other));
    }
}

/// Standard base64 with padding, for the vault envelope.
pub fn base64_encode(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (chunk[0] as u32) << 16 | (*chunk.get(1).unwrap_or(&0) as u32) << 8 | *chunk.get(2).unwrap_or(&0) as u32;
        out.push(ALPHABET[(n >> 18) as usize & 63] as char);
        out.push(ALPHABET[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { ALPHABET[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { ALPHABET[n as usize & 63] as char } else { '=' });
    }
    out
}

/// The machine's list of approved Python tool code, shared with the VS Code extension and the Node host
/// (core `platform/node/sharedApprovals.ts`): `%LOCALAPPDATA%\light-code\approvals\approved-tools.json`.
/// It used to live in Fire Code's own data folder, which the extension never read - so a tool approved
/// in one was asked about again in the other.
pub fn shared_approvals_file() -> PathBuf {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(std::env::var_os("USERPROFILE").unwrap_or_default()).join("AppData").join("Local"));
    base.join("light-code").join("approvals").join("approved-tools.json")
}

/// Copies the hashes in Fire Code's earlier list into the shared one, so nothing approved before is asked
/// about again. Adds, never replaces: an entry already in the shared list is kept as it is. Returns how
/// many were added; a missing or unreadable earlier list adds none.
pub fn merge_approvals(old: &Path, shared: &Path) -> usize {
    let read = |file: &Path| -> serde_json::Map<String, serde_json::Value> {
        std::fs::read_to_string(file)
            .ok()
            .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
            .and_then(|value| value.get("hashes").and_then(|h| h.as_object()).cloned())
            .unwrap_or_default()
    };
    let earlier = read(old);
    if earlier.is_empty() {
        return 0;
    }
    let mut hashes = read(shared);
    let mut added = 0;
    for (hash, entry) in earlier {
        if !hashes.contains_key(&hash) {
            hashes.insert(hash, entry);
            added += 1;
        }
    }
    if added > 0 {
        let text = serde_json::json!({ "version": 1, "hashes": hashes }).to_string();
        if crate::state::write_atomic(shared, &text).is_err() {
            return 0;
        }
    }
    added
}

#[cfg(test)]
mod approvals_tests {
    use super::*;

    #[test]
    fn the_shared_list_is_where_core_looks() {
        let core = include_str!("../../../../packages/core/src/platform/node/sharedApprovals.ts");
        assert!(core.contains("path.join('light-code', 'approvals')"));
        assert!(core.contains("SHARED_APPROVALS_FILE = 'approved-tools.json'"));
        let file = shared_approvals_file();
        assert!(file.ends_with(Path::new("light-code").join("approvals").join("approved-tools.json")));
    }

    #[test]
    fn earlier_approvals_are_added_and_nothing_is_replaced() {
        let dir = std::env::temp_dir().join(format!("fire-approvals-{}", crate::state::now_millis()));
        std::fs::create_dir_all(&dir).unwrap();
        let old = dir.join("old.json");
        let shared = dir.join("shared").join("approved-tools.json");
        std::fs::write(&old, r#"{"version":1,"hashes":{"aaa":{"name":"one","at":"x"},"bbb":{"name":"two","at":"x"}}}"#).unwrap();
        crate::state::write_atomic(&shared, r#"{"version":1,"hashes":{"bbb":{"name":"kept","at":"y"}}}"#).unwrap();
        assert_eq!(merge_approvals(&old, &shared), 1);
        let merged: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&shared).unwrap()).unwrap();
        assert_eq!(merged["hashes"]["aaa"]["name"], "one");
        assert_eq!(merged["hashes"]["bbb"]["name"], "kept");
        assert_eq!(merge_approvals(&old, &shared), 0);
        assert_eq!(merge_approvals(&dir.join("missing.json"), &shared), 0);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
