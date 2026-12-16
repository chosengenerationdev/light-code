//! The window's watchdog. Fire Code's window is one thread: every click, every agent's output line, the 3-second timer
//! and every message to the page run on it, one after another. Anything slow there - a file on a share that does not
//! answer, a burst of output - freezes every tab and box at once. Reported: "sometimes Fire Code fully freezes, I had to
//! kill it from Task Manager", with nothing to say why.
//!
//! The event loop names what it is doing (`Busy::begin`, `step` inside long work); a thread of its own looks every
//! second, and when the same piece of work has held the window for `STALL` it writes `freezes/freeze-<time>.log` in the
//! data folder - what it was doing and for how long - and a minidump of Fire Code beside it (every thread's stack, so the
//! line it is stuck on can be read even when the user ends up killing it). When the window comes back, the log says how
//! long it was gone and the page says so too. Newest ten kept.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// How long one piece of work may hold the window before it is written down.
pub const STALL: Duration = Duration::from_secs(8);
const KEEP: usize = 10;

struct Current {
    label: String,
    since: Instant,
    /// Counts every `begin`, so the watchdog can tell one long stall from two in a row.
    serial: u64,
}

static BUSY: Mutex<Option<Current>> = Mutex::new(None);
static SERIAL: Mutex<u64> = Mutex::new(0);
/// Time the window spent per kind of work since the watchdog last looked: many short pieces can keep it as busy as
/// one long one (a burst of output from an agent), and that freezes it just the same.
static SPENT: Mutex<Vec<(String, u32, Duration)>> = Mutex::new(Vec::new());
/// Busy this much of `FLOOD_WINDOW` counts as a freeze too.
const FLOOD_WINDOW: usize = 10;
const FLOOD_BUSY: Duration = Duration::from_millis(8500);

/// The window is working on something until this is dropped.
pub struct Busy(());

impl Busy {
    pub fn begin(label: impl Into<String>) -> Busy {
        let serial = {
            let mut n = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
            *n += 1;
            *n
        };
        *BUSY.lock().unwrap_or_else(|e| e.into_inner()) = Some(Current { label: label.into(), since: Instant::now(), serial });
        Busy(())
    }
}

impl Drop for Busy {
    fn drop(&mut self) {
        let done = BUSY.lock().unwrap_or_else(|e| e.into_inner()).take();
        if let Some(done) = done {
            let took = done.since.elapsed();
            // Short pieces only: one long one is a stall, reported on its own (and a dialog the person kept open is neither).
            if took >= Duration::from_millis(1) && took < Duration::from_secs(1) {
                let mut spent = SPENT.lock().unwrap_or_else(|e| e.into_inner());
                if let Some(entry) = spent.iter_mut().find(|(label, _, _)| *label == done.label) {
                    entry.1 += 1;
                    entry.2 += took;
                } else if spent.len() < 64 {
                    spent.push((done.label, 1, took));
                }
            }
        }
    }
}

/// What the window spent its time on since the last call, and clears it.
fn take_spent() -> Vec<(String, u32, Duration)> {
    std::mem::take(&mut *SPENT.lock().unwrap_or_else(|e| e.into_inner()))
}

/// The last seconds' work merged, most time first; whether it adds up to a flooded window.
fn flooded(seconds: &[Vec<(String, u32, Duration)>]) -> Option<Vec<(String, u32, Duration)>> {
    let mut merged: Vec<(String, u32, Duration)> = Vec::new();
    for second in seconds {
        for (label, count, took) in second {
            match merged.iter_mut().find(|(l, _, _)| l == label) {
                Some(entry) => {
                    entry.1 += count;
                    entry.2 += *took;
                }
                None => merged.push((label.clone(), *count, *took)),
            }
        }
    }
    let total: Duration = merged.iter().map(|(_, _, t)| *t).sum();
    if seconds.len() < FLOOD_WINDOW || total < FLOOD_BUSY {
        return None;
    }
    merged.sort_by(|a, b| b.2.cmp(&a.2));
    Some(merged)
}

/// Names the part of the current work now running (the timer's monitoring, its git refresh...), keeping its start.
pub fn step(label: impl Into<String>) {
    if let Some(current) = BUSY.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
        current.label = label.into();
    }
}

/// What the window is doing and for how long, when it is doing something.
fn now_busy() -> Option<(String, Duration, u64)> {
    BUSY.lock().unwrap_or_else(|e| e.into_inner()).as_ref().map(|c| (c.label.clone(), c.since.elapsed(), c.serial))
}

/// Starts the watchdog. `recovered` is told how long the window was gone and where it was written, once it is back.
pub fn spawn(dir: PathBuf, recovered: impl Fn(String) + Send + 'static) {
    std::thread::spawn(move || {
        let mut reported: Option<(u64, PathBuf, String, Duration)> = None;
        let mut recent: std::collections::VecDeque<Vec<(String, u32, Duration)>> = std::collections::VecDeque::new();
        let mut flood_written: Option<Instant> = None;
        loop {
            std::thread::sleep(Duration::from_secs(1));
            recent.push_back(take_spent());
            while recent.len() > FLOOD_WINDOW {
                recent.pop_front();
            }
            let seconds: Vec<_> = recent.iter().cloned().collect();
            if let Some(work) = flooded(&seconds) {
                // Once a minute at most: a flood that lasts writes one log, not one a second.
                if flood_written.map(|t| t.elapsed() > Duration::from_secs(60)).unwrap_or(true) {
                    if let Some(path) = write_flood(&dir, &work) {
                        recovered(format!(
                            "Fire Code was busy almost all of the last {FLOOD_WINDOW} seconds, mostly {} - it may have felt frozen. Details: {}",
                            work.first().map(|w| w.0.as_str()).unwrap_or("?"),
                            path.display()
                        ));
                    }
                    flood_written = Some(Instant::now());
                }
                recent.clear();
            }
            // A file or message dialog of ours is open: its own message loop keeps the window alive, and the person
            // is choosing something - not a freeze.
            let busy = if dialog_open() { None } else { now_busy() };
            if busy.is_none() && reported.is_none() && dialog_open() {
                continue;
            }
            match (&busy, &reported) {
                (Some((label, held, serial)), None) if *held >= STALL => {
                    let log = write_stall(&dir, label, *held);
                    reported = log.map(|path| (*serial, path, label.clone(), *held));
                }
                (Some((label, held, serial)), Some((was, path, _, _))) if serial == was => {
                    // Still stuck: the log keeps the latest length and step.
                    let line = format!("still not answering after {} s, now: {label}\n", held.as_secs());
                    append(path, &line);
                    reported = Some((*serial, path.clone(), label.clone(), *held));
                }
                (_, Some((_, path, label, held))) => {
                    let gone = held.as_secs() + 1;
                    append(path, &format!("answering again after about {gone} s\n"));
                    recovered(format!(
                        "Fire Code stopped answering for about {gone} seconds while {label}. What it was doing is written in {}; send it with a report if it happens again.",
                        path.display()
                    ));
                    reported = None;
                }
                _ => {}
            }
        }
    });
}

fn append(path: &Path, text: &str) {
    use std::io::Write;
    if let Ok(mut file) = std::fs::OpenOptions::new().append(true).open(path) {
        let _ = file.write_all(text.as_bytes());
    }
}

fn write_stall(dir: &Path, label: &str, held: Duration) -> Option<PathBuf> {
    std::fs::create_dir_all(dir).ok()?;
    let stamp = crate::state::now_millis();
    let log = dir.join(format!("freeze-{stamp}.log"));
    let dump = dir.join(format!("freeze-{stamp}.dmp"));
    let dumped = write_minidump(&dump);
    let text = format!(
        "Fire Code {} stopped answering.\nIt was: {label}\nfor {} s so far.\n{}\n",
        env!("CARGO_PKG_VERSION"),
        held.as_secs(),
        match &dumped {
            Ok(()) => format!("Every thread's stack: {}", dump.display()),
            Err(why) => format!("No minidump: {why}"),
        }
    );
    std::fs::write(&log, text).ok()?;
    prune(dir);
    Some(log)
}

fn write_flood(dir: &Path, work: &[(String, u32, Duration)]) -> Option<PathBuf> {
    std::fs::create_dir_all(dir).ok()?;
    let log = dir.join(format!("freeze-{}.log", crate::state::now_millis()));
    let mut text = format!(
        "Fire Code {} was busy almost all of the last {FLOOD_WINDOW} seconds, with many short pieces of work:\n",
        env!("CARGO_PKG_VERSION")
    );
    for (label, count, took) in work.iter().take(12) {
        text.push_str(&format!("  {:>6} ms in {count} x {label}\n", took.as_millis()));
    }
    std::fs::write(&log, text).ok()?;
    prune(dir);
    Some(log)
}

/// Only the newest freezes are kept, logs and dumps alike.
fn prune(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    let mut logs: Vec<PathBuf> = entries.filter_map(|e| e.ok().map(|e| e.path())).filter(|p| p.extension().is_some_and(|x| x == "log")).collect();
    logs.sort();
    while logs.len() > KEEP {
        let old = logs.remove(0);
        let _ = std::fs::remove_file(old.with_extension("dmp"));
        let _ = std::fs::remove_file(&old);
    }
}

/// Whether a dialog window (#32770: file pickers, message boxes) of this process is on screen.
#[cfg(windows)]
fn dialog_open() -> bool {
    type Hwnd = *mut core::ffi::c_void;
    #[link(name = "user32")]
    extern "system" {
        fn EnumWindows(callback: extern "system" fn(Hwnd, isize) -> i32, param: isize) -> i32;
        fn GetWindowThreadProcessId(window: Hwnd, process: *mut u32) -> u32;
        fn GetClassNameW(window: Hwnd, name: *mut u16, max: i32) -> i32;
        fn IsWindowVisible(window: Hwnd) -> i32;
    }
    extern "system" fn each(window: Hwnd, found: isize) -> i32 {
        // SAFETY: `found` is the address of the bool below, alive for the whole EnumWindows call; the window
        // handle comes from EnumWindows and the buffer is sized as passed.
        unsafe {
            let mut pid = 0u32;
            GetWindowThreadProcessId(window, &mut pid);
            if pid != std::process::id() || IsWindowVisible(window) == 0 {
                return 1;
            }
            let mut name = [0u16; 16];
            let n = GetClassNameW(window, name.as_mut_ptr(), name.len() as i32);
            if n > 0 && String::from_utf16_lossy(&name[..n as usize]) == "#32770" {
                *(found as *mut bool) = true;
                return 0;
            }
        }
        1
    }
    let mut found = false;
    // SAFETY: the callback only writes through the pointer to `found`, which outlives the call.
    unsafe {
        EnumWindows(each, &mut found as *mut bool as isize);
    }
    found
}

#[cfg(not(windows))]
fn dialog_open() -> bool {
    false
}

#[cfg(windows)]
fn write_minidump(path: &Path) -> Result<(), String> {
    use std::os::windows::io::AsRawHandle;
    #[link(name = "dbghelp")]
    extern "system" {
        fn MiniDumpWriteDump(
            process: *mut core::ffi::c_void,
            process_id: u32,
            file: *mut core::ffi::c_void,
            dump_type: i32,
            exception: *const core::ffi::c_void,
            user_stream: *const core::ffi::c_void,
            callback: *const core::ffi::c_void,
        ) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> *mut core::ffi::c_void;
    }
    // Thread stacks and what they point at; not the whole heap (a dump of a gigabyte of pages helps nobody).
    const MINIDUMP_WITH_INDIRECTLY_REFERENCED_MEMORY: i32 = 0x40;
    const MINIDUMP_WITH_THREAD_INFO: i32 = 0x1000;
    let file = std::fs::File::create(path).map_err(|e| e.to_string())?;
    // SAFETY: a real process handle (the pseudo-handle of this process), an open file, and null optional streams.
    let ok = unsafe {
        MiniDumpWriteDump(
            GetCurrentProcess(),
            std::process::id(),
            file.as_raw_handle(),
            MINIDUMP_WITH_INDIRECTLY_REFERENCED_MEMORY | MINIDUMP_WITH_THREAD_INFO,
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
        )
    };
    if ok == 0 {
        drop(file);
        let _ = std::fs::remove_file(path);
        return Err(std::io::Error::last_os_error().to_string());
    }
    Ok(())
}

#[cfg(not(windows))]
fn write_minidump(_path: &Path) -> Result<(), String> {
    Err("minidumps are written on Windows only".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_stall_is_written_with_what_the_window_was_doing_and_a_dump() {
        let dir = std::env::temp_dir().join(format!("fc-freeze-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let log = write_stall(&dir, "the 3-second timer: monitoring", Duration::from_secs(9)).unwrap();
        let text = std::fs::read_to_string(&log).unwrap();
        assert!(text.contains("It was: the 3-second timer: monitoring"), "{text}");
        assert!(text.contains("for 9 s"), "{text}");
        #[cfg(windows)]
        assert!(log.with_extension("dmp").metadata().map(|m| m.len() > 0).unwrap_or(false), "{text}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn many_short_pieces_that_fill_the_window_count_as_a_freeze() {
        let second = |ms: u64| vec![("reading what an agent process printed".to_string(), 400, Duration::from_millis(ms))];
        let busy: Vec<_> = (0..FLOOD_WINDOW).map(|_| second(900)).collect();
        let work = flooded(&busy).expect("9 s of 10 is flooded");
        assert_eq!(work[0].1, 4000);
        let calm: Vec<_> = (0..FLOOD_WINDOW).map(|_| second(200)).collect();
        assert!(flooded(&calm).is_none());
        assert!(flooded(&busy[..3]).is_none(), "not judged before ten seconds are seen");
        let dir = std::env::temp_dir().join(format!("fc-flood-{}", std::process::id()));
        let log = write_flood(&dir, &work).unwrap();
        assert!(std::fs::read_to_string(&log).unwrap().contains("4000 x reading what an agent process printed"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn begin_names_the_work_and_drop_clears_it() {
        {
            let _busy = Busy::begin("a click");
            step("a click: saving");
            assert_eq!(now_busy().map(|b| b.0), Some("a click: saving".to_string()));
        }
        assert!(now_busy().is_none());
    }
}
