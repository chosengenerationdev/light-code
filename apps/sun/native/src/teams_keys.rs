//! `fire-fs` op `teamsEnter`: presses Enter in Microsoft Teams once it is safely in front, for
//! `teams_open_chat` with `send: true` (office/teams.ts).
//!
//! It was a Windows PowerShell script compiling C# at run time (`Add-Type`); the user asked for no
//! PowerShell at all, because that shape raised security alerts on managed machines. The rules are the
//! script's, unchanged:
//!
//! - A synthesised key goes to whatever window has focus, not to Teams. So Enter is pressed only after a
//!   Teams window (`ms-teams` or `teams`) has been the foreground window, unchanged, for `SETTLE_MS`, and
//!   only if it is still that window immediately before the key goes down. Anything else presses nothing
//!   and says which window was in front instead.
//! - Nothing the model wrote reaches this: the request carries only `dry` and `waitSeconds`.
//! - `dry` reports what would happen and presses nothing (for tests).

use serde_json::{json, Value};
use std::time::{Duration, Instant};

/// Teams' process names: new Teams, then classic.
const TEAMS_PROCESSES: &[&str] = &["ms-teams", "teams"];
/// How long Teams must have been in front, unchanged, before Enter: long enough for the chat to load.
const SETTLE_MS: u128 = 2500;
/// How long to wait for Teams to come to the front at all, unless the request says otherwise.
const WAIT_SECONDS: u64 = 20;

pub fn run(r: &Value) -> Result<Value, String> {
    #[cfg(windows)]
    {
        let dry = r.get("dry").and_then(Value::as_bool).unwrap_or(false);
        let wait = r.get("waitSeconds").and_then(Value::as_u64).unwrap_or(WAIT_SECONDS).min(120);
        Ok(press_enter(dry, wait))
    }
    #[cfg(not(windows))]
    {
        let _ = r;
        Err("Teams keypresses are Windows only.".into())
    }
}

#[cfg(windows)]
fn press_enter(dry: bool, wait_seconds: u64) -> Value {
    use windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

    let deadline = Instant::now() + Duration::from_secs(wait_seconds);
    let mut since: Option<Instant> = None;
    let mut window: isize = 0;
    let mut ready = false;
    let mut last = String::new();
    while Instant::now() < deadline {
        let h = unsafe { GetForegroundWindow() } as isize;
        last = foreground_name(h);
        if TEAMS_PROCESSES.contains(&last.as_str()) {
            match since {
                Some(start) if h == window => {
                    if start.elapsed().as_millis() >= SETTLE_MS {
                        ready = true;
                        break;
                    }
                }
                _ => {
                    since = Some(Instant::now());
                    window = h;
                }
            }
        } else {
            since = None;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    if !ready {
        return json!({ "outcome": "not-foreground", "detail": last });
    }
    // Checked again immediately before the key goes down: the person may have clicked away.
    let now = unsafe { GetForegroundWindow() } as isize;
    if now != window || !TEAMS_PROCESSES.contains(&foreground_name(now).as_str()) {
        return json!({ "outcome": "lost-focus" });
    }
    if dry {
        return json!({ "outcome": "sent", "detail": "dry" });
    }
    unsafe {
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{keybd_event, KEYEVENTF_KEYUP, VK_RETURN};
        keybd_event(VK_RETURN as u8, 0, 0, 0);
        keybd_event(VK_RETURN as u8, 0, KEYEVENTF_KEYUP, 0);
    }
    json!({ "outcome": "sent" })
}

/// The lower-case program name (no `.exe`) of the process owning a window, or empty.
#[cfg(windows)]
fn foreground_name(hwnd: isize) -> String {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
    use windows_sys::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;
    if hwnd == 0 {
        return String::new();
    }
    unsafe {
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd as _, &mut pid);
        if pid == 0 {
            return String::new();
        }
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return String::new();
        }
        let mut buffer = [0u16; 1024];
        let mut size = buffer.len() as u32;
        let ok = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, buffer.as_mut_ptr(), &mut size);
        CloseHandle(process);
        if ok == 0 {
            return String::new();
        }
        let path = String::from_utf16_lossy(&buffer[..size as usize]);
        std::path::Path::new(&path).file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default()
    }
}
