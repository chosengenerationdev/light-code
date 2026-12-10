//! A program in a Windows pseudoconsole (ConPTY), for Fire Open Code's terminal tabs (docs/fire-open-code.md).
//!
//! The user's own OpenCode is a terminal program; to look and feel exactly like it does in their terminal, each tab
//! runs it in a pseudoconsole and draws the bytes with xterm.js. Nothing is emulated here: ConPTY gives the program a
//! real console and hands back its VT output, and keys go back as VT input.
//!
//! The child is put in the chat's job object, so stopping the chat (or Fire Open Code going away) ends it with
//! everything else the chat started.

use std::ffi::c_void;
use std::path::Path;
use std::sync::{Arc, Mutex};

use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, HANDLE, INVALID_HANDLE_VALUE};
use windows_sys::Win32::Storage::FileSystem::{ReadFile, WriteFile};
use windows_sys::Win32::System::Console::{ClosePseudoConsole, CreatePseudoConsole, ResizePseudoConsole, COORD, HPCON};
use windows_sys::Win32::System::JobObjects::AssignProcessToJobObject;
use windows_sys::Win32::System::Pipes::CreatePipe;
use windows_sys::Win32::System::Threading::{
    CreateProcessW, DeleteProcThreadAttributeList, GetExitCodeProcess, InitializeProcThreadAttributeList, TerminateProcess,
    UpdateProcThreadAttribute, WaitForSingleObject, CREATE_UNICODE_ENVIRONMENT, EXTENDED_STARTUPINFO_PRESENT, INFINITE,
    LPPROC_THREAD_ATTRIBUTE_LIST, PROCESS_INFORMATION, PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, STARTF_USESTDHANDLES, STARTUPINFOEXW,
};

/// One running program in a pseudoconsole. Dropping it ends the program.
pub struct Pty {
    console: Arc<Mutex<HPCON>>,
    input: HANDLE,
    process: HANDLE,
}

// The handles are used from the UI thread (write, resize) and the waiter thread; all are thread-safe kernel objects.
unsafe impl Send for Pty {}
unsafe impl Sync for Pty {}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

/// One argument quoted for a Windows command line (CommandLineToArgvW's rules).
pub fn quote_arg(arg: &str) -> String {
    if !arg.is_empty() && !arg.contains([' ', '\t', '"']) {
        return arg.to_string();
    }
    let mut out = String::from("\"");
    let mut backslashes = 0usize;
    for c in arg.chars() {
        match c {
            '\\' => backslashes += 1,
            '"' => {
                out.push_str(&"\\".repeat(backslashes * 2 + 1));
                out.push('"');
                backslashes = 0;
            }
            _ => {
                out.push_str(&"\\".repeat(backslashes));
                out.push(c);
                backslashes = 0;
            }
        }
    }
    out.push_str(&"\\".repeat(backslashes * 2));
    out.push('"');
    out
}

/// The current environment with `extra` laid over it (names compared without case), as a UTF-16 block.
fn environment_block(extra: &[(String, String)]) -> Vec<u16> {
    let mut vars: Vec<(String, String)> = std::env::vars().collect();
    for (name, value) in extra {
        vars.retain(|(existing, _)| !existing.eq_ignore_ascii_case(name));
        vars.push((name.clone(), value.clone()));
    }
    vars.sort_by(|a, b| a.0.to_uppercase().cmp(&b.0.to_uppercase()));
    let mut block = Vec::new();
    for (name, value) in vars {
        block.extend(format!("{name}={value}").encode_utf16());
        block.push(0);
    }
    block.push(0);
    block
}

impl Pty {
    /// Starts `program args...` in a pseudoconsole of `cols` x `rows`, in `cwd`, with `env` over the current environment.
    /// `on_output` gets the program's VT output as it comes; `on_exit` its exit code, once.
    #[allow(clippy::too_many_arguments)]
    pub fn spawn(
        program: &Path,
        args: &[String],
        cwd: &Path,
        env: &[(String, String)],
        cols: i16,
        rows: i16,
        job: Option<HANDLE>,
        on_output: impl Fn(Vec<u8>) + Send + 'static,
        on_exit: impl FnOnce(u32) + Send + 'static,
    ) -> Result<Pty, String> {
        unsafe {
            let (mut in_read, mut in_write, mut out_read, mut out_write): (HANDLE, HANDLE, HANDLE, HANDLE) =
                (std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut());
            if CreatePipe(&mut in_read, &mut in_write, std::ptr::null(), 0) == 0 || CreatePipe(&mut out_read, &mut out_write, std::ptr::null(), 0) == 0 {
                return Err(format!("Windows could not create the terminal's pipes (error {}).", GetLastError()));
            }
            let mut console: HPCON = 0;
            let size = COORD { X: cols.max(20), Y: rows.max(5) };
            let hr = CreatePseudoConsole(size, in_read, out_write, 0, &mut console);
            // The pseudoconsole holds its own copies of these two.
            CloseHandle(in_read);
            CloseHandle(out_write);
            if hr != 0 {
                CloseHandle(in_write);
                CloseHandle(out_read);
                return Err(format!("Windows could not create a pseudoconsole (0x{hr:08x}). It needs Windows 10 1809 or later."));
            }

            let mut list_size: usize = 0;
            InitializeProcThreadAttributeList(std::ptr::null_mut(), 1, 0, &mut list_size);
            let mut list_buffer = vec![0u8; list_size];
            let list = list_buffer.as_mut_ptr() as LPPROC_THREAD_ATTRIBUTE_LIST;
            if InitializeProcThreadAttributeList(list, 1, 0, &mut list_size) == 0
                || UpdateProcThreadAttribute(
                    list,
                    0,
                    PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE as usize,
                    console as *const c_void,
                    std::mem::size_of::<HPCON>(),
                    std::ptr::null_mut(),
                    std::ptr::null(),
                ) == 0
            {
                ClosePseudoConsole(console);
                CloseHandle(in_write);
                CloseHandle(out_read);
                return Err(format!("Windows could not attach the pseudoconsole (error {}).", GetLastError()));
            }

            let mut startup: STARTUPINFOEXW = std::mem::zeroed();
            startup.StartupInfo.cb = std::mem::size_of::<STARTUPINFOEXW>() as u32;
            startup.lpAttributeList = list;
            // No inherited std handles: with a redirected parent the child would write there instead of to the console.
            startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
            let mut command_line = std::iter::once(quote_arg(&program.display().to_string()))
                .chain(args.iter().map(|arg| quote_arg(arg)))
                .collect::<Vec<_>>()
                .join(" ");
            command_line.push('\0');
            let mut command_wide: Vec<u16> = command_line.encode_utf16().collect();
            let mut block = environment_block(env);
            let cwd_wide = wide(&cwd.display().to_string());
            let mut info: PROCESS_INFORMATION = std::mem::zeroed();
            let created = CreateProcessW(
                std::ptr::null(),
                command_wide.as_mut_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                0,
                EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT,
                block.as_mut_ptr() as *const c_void,
                cwd_wide.as_ptr(),
                &startup.StartupInfo,
                &mut info,
            );
            DeleteProcThreadAttributeList(list);
            if created == 0 {
                let error = GetLastError();
                ClosePseudoConsole(console);
                CloseHandle(in_write);
                CloseHandle(out_read);
                return Err(format!("Could not start {} (Windows error {error}).", program.display()));
            }
            CloseHandle(info.hThread);
            if let Some(job) = job {
                AssignProcessToJobObject(job, info.hProcess);
            }

            let console = Arc::new(Mutex::new(console));
            // Output: read until the pseudoconsole closes its end.
            let reader = out_read as usize;
            std::thread::spawn(move || {
                let handle = reader as HANDLE;
                let mut buffer = vec![0u8; 16 * 1024];
                loop {
                    let mut read: u32 = 0;
                    let ok = ReadFile(handle, buffer.as_mut_ptr(), buffer.len() as u32, &mut read, std::ptr::null_mut());
                    if ok == 0 || read == 0 {
                        break;
                    }
                    on_output(buffer[..read as usize].to_vec());
                }
                CloseHandle(handle);
            });
            // Exit: wait for the program, then close the console so the reader sees the end.
            let (process, waiter_console) = (info.hProcess as usize, console.clone());
            std::thread::spawn(move || {
                let handle = process as HANDLE;
                WaitForSingleObject(handle, INFINITE);
                let mut code: u32 = 0;
                GetExitCodeProcess(handle, &mut code);
                // The console still holds the last output when the program ends; closing at once loses it.
                std::thread::sleep(std::time::Duration::from_millis(500));
                if let Ok(mut guard) = waiter_console.lock() {
                    if *guard != 0 {
                        ClosePseudoConsole(*guard);
                        *guard = 0;
                    }
                }
                on_exit(code);
            });
            Ok(Pty { console, input: in_write, process: info.hProcess })
        }
    }

    /// Keys and pasted text, as the terminal page sends them (VT input).
    pub fn write(&self, bytes: &[u8]) -> bool {
        if self.input.is_null() || self.input == INVALID_HANDLE_VALUE {
            return false;
        }
        let mut written: u32 = 0;
        unsafe { WriteFile(self.input, bytes.as_ptr(), bytes.len() as u32, &mut written, std::ptr::null_mut()) != 0 }
    }

    pub fn resize(&self, cols: i16, rows: i16) {
        if let Ok(guard) = self.console.lock() {
            if *guard != 0 {
                unsafe {
                    ResizePseudoConsole(*guard, COORD { X: cols.max(20), Y: rows.max(5) });
                }
            }
        }
    }
}

impl Drop for Pty {
    fn drop(&mut self) {
        unsafe {
            TerminateProcess(self.process, 1);
            CloseHandle(self.process);
            CloseHandle(self.input);
            if let Ok(mut guard) = self.console.lock() {
                if *guard != 0 {
                    ClosePseudoConsole(*guard);
                    *guard = 0;
                }
            }
        }
    }
}

/// The program a launcher names: npm's `opencode.cmd`, `opencode.ps1` and extensionless `opencode` script each say
/// `"<their folder>/node_modules/<package>/bin/opencode.exe"`. Read, never run - starting a `.cmd` directly is what
/// Windows refuses with error 193. Covers OpenCode 1 (`opencode-ai`) and 2 (`@opencode/cli`) and any later package.
fn exe_named_in_launcher(launcher: &std::path::Path) -> Option<std::path::PathBuf> {
    let text = std::fs::read_to_string(launcher).ok()?;
    let folder = launcher.parent()?;
    let mut rest = text.as_str();
    while let Some(at) = rest.find("node_modules") {
        let tail = &rest[at..];
        let end = tail.find(|c: char| c == '"' || c == '\'' || c.is_whitespace()).unwrap_or(tail.len());
        let relative = &tail[..end];
        if relative.to_ascii_lowercase().ends_with(".exe") {
            let path = folder.join(relative.replace('/', "\\"));
            if path.is_file() {
                return Some(path);
            }
        }
        rest = &tail[end.max(1)..];
    }
    // Known package layouts, for an OpenCode launcher this cannot read - never for some other file beside them.
    let named_opencode = launcher.file_stem().map(|s| s.to_string_lossy().eq_ignore_ascii_case("opencode")).unwrap_or(false);
    if !named_opencode {
        return None;
    }
    for package in [["@opencode", "cli"].as_slice(), ["opencode-ai"].as_slice()] {
        let mut path = folder.join("node_modules");
        for part in package {
            path = path.join(part);
        }
        let path = path.join("bin").join("opencode.exe");
        if path.is_file() {
            return Some(path);
        }
    }
    None
}

/// What someone chose as "OpenCode" - the program, npm's launcher beside it, or a folder holding either - as the
/// program to start. `None` when it names nothing OpenCode can be started from.
pub fn resolve_opencode(given: &std::path::Path) -> Option<std::path::PathBuf> {
    if given.is_dir() {
        for name in ["opencode.exe", "opencode.cmd", "opencode"] {
            if let Some(found) = resolve_opencode(&given.join(name)) {
                return Some(found);
            }
        }
        return exe_named_in_launcher(&given.join("opencode.cmd"));
    }
    if !given.is_file() {
        return None;
    }
    let is_exe = given.extension().map(|e| e.eq_ignore_ascii_case("exe")).unwrap_or(false);
    if is_exe {
        return Some(given.to_path_buf());
    }
    exe_named_in_launcher(given)
}

/// The user's own OpenCode: the program chosen in Settings, else `FIRE_OPEN_CODE_OPENCODE`, else on PATH as an exe
/// or behind npm's launcher (its package's own binary). Never a shell.
pub fn find_opencode() -> Option<std::path::PathBuf> {
    for given in [crate::edition::opencode_program(), std::env::var_os("FIRE_OPEN_CODE_OPENCODE").map(std::path::PathBuf::from)].into_iter().flatten() {
        if let Some(found) = resolve_opencode(&given) {
            return Some(found);
        }
    }
    let path = std::env::var_os("PATH")?;
    for folder in std::env::split_paths(&path) {
        let direct = folder.join("opencode.exe");
        if direct.is_file() {
            return Some(direct);
        }
        for launcher in ["opencode.cmd", "opencode.ps1", "opencode"] {
            if folder.join(launcher).is_file() {
                if let Some(found) = exe_named_in_launcher(&folder.join(launcher)) {
                    return Some(found);
                }
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quotes_like_windows_reads_them() {
        assert_eq!(quote_arg("plain"), "plain");
        assert_eq!(quote_arg("with space"), "\"with space\"");
        assert_eq!(quote_arg("C:\\Program Files\\x\\"), "\"C:\\Program Files\\x\\\\\"");
        assert_eq!(quote_arg("say \"hi\""), "\"say \\\"hi\\\"\"");
        assert_eq!(quote_arg(""), "\"\"");
    }

    #[test]
    fn a_program_in_a_pseudoconsole_is_read_and_ends() {
        let output = Arc::new(Mutex::new(Vec::<u8>::new()));
        let (done_tx, done_rx) = std::sync::mpsc::channel();
        let sink = output.clone();
        let cmd = std::path::PathBuf::from(std::env::var("ComSpec").unwrap_or_else(|_| "C:\\Windows\\System32\\cmd.exe".into()));
        let pty = Pty::spawn(
            &cmd,
            &["/c".into(), "echo fire-open-code-%FOC_PROBE% & ping -n 2 127.0.0.1 >nul".into()],
            &std::env::temp_dir(),
            &[("FOC_PROBE".into(), "ok".into())],
            80,
            24,
            None,
            move |bytes| sink.lock().unwrap().extend(bytes),
            move |code| {
                let _ = done_tx.send(code);
            },
        )
        .expect("spawn");
        let code = done_rx.recv_timeout(std::time::Duration::from_secs(20)).expect("exit");
        assert_eq!(code, 0);
        std::thread::sleep(std::time::Duration::from_millis(300));
        let text = String::from_utf8_lossy(&output.lock().unwrap()).to_string();
        assert!(text.contains("fire-open-code-ok"), "{text}");
        drop(pty);
    }
}
