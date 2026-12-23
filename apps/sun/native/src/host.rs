//! One Light Code Node host per codebase, each in its own Windows job object.
//!
//! The job is what makes stopping a codebase *complete*: the host spawns MCP servers, a Python
//! worker, ripgrep and shell commands, and `child.kill()` reaches none of them (CLAUDE.md §16).
//! Terminating the job takes the whole tree. It is also created with KILL_ON_JOB_CLOSE, so if Fire Code
//! itself is killed the OS closes the handle and every process it started goes with it - nothing is
//! left running behind a window that is gone.
//!
//! The job doubles as the memory meter: it knows every process in the tree, so one query answers
//! "what does this codebase cost" without walking parent ids.

use serde::Deserialize;
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::{ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};

use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectBasicProcessIdList, JobObjectExtendedLimitInformation,
    QueryInformationJobObject, SetInformationJobObject, TerminateJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
use windows_sys::Win32::System::ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS, PROCESS_MEMORY_COUNTERS_EX2};
use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_QUOTA, PROCESS_TERMINATE};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// What the host process tells Fire Code, read from its stdout.
pub enum HostEvent {
    Url { id: String, generation: u64, url: String },
    Notify { id: String, message: String, level: String, report_path: Option<String> },
    Exited { id: String, generation: u64, code: Option<i32>, tail: String },
    /// A `light-code-monitor:` line: a chat's agent asking the monitoring engine something, or the
    /// monitoring executor answering a fetch. Answered on the host's stdin (`HostProcess::send_line`).
    Monitor { id: String, generation: u64, payload: serde_json::Value },
    /// A `light-code-opencode:` line (Fire Open Code): the layer is ready and how to start OpenCode on it, or a tool
    /// waits for approval. Never logged - `ready` carries secret values for OpenCode's environment.
    OpenCode { id: String, generation: u64, payload: serde_json::Value },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NotifyLine {
    message: String,
    #[serde(default)]
    level: Option<String>,
    #[serde(default)]
    report_path: Option<String>,
}

pub struct HostProcess {
    job: HANDLE,
    /// Kept open after the vault key (`--control-stdin`): Fire Code's answers to the host, one JSON line each.
    stdin: Option<Arc<Mutex<ChildStdin>>>,
}

// The job handle is used from the main thread and the memory sampler; both only call thread-safe
// kernel functions on it.
unsafe impl Send for HostProcess {}

impl HostProcess {
    /// Every process in this codebase's tree, ended at once.
    pub fn stop(&self) {
        unsafe {
            TerminateJobObject(self.job, 1);
        }
    }

    /// Working-set bytes summed over the whole tree: the host, its MCP servers, its Python worker.
    pub fn memory(&self) -> u64 {
        job_memory(self.job)
    }

    /// The job every process of this codebase's tree runs in, so OpenCode's terminal ends with its host.
    pub fn job(&self) -> HANDLE {
        self.job
    }

    /// One JSON line to the host. False when it could not be written - the host has gone.
    pub fn send_line(&self, value: &serde_json::Value) -> bool {
        let Some(stdin) = &self.stdin else { return false };
        let Ok(mut guard) = stdin.lock() else { return false };
        writeln!(guard, "{value}").and_then(|()| guard.flush()).is_ok()
    }
}

impl Drop for HostProcess {
    fn drop(&mut self) {
        unsafe {
            // KILL_ON_JOB_CLOSE: closing the last handle ends the tree. Dropping a host means it is done.
            TerminateJobObject(self.job, 1);
            CloseHandle(self.job);
        }
    }
}

pub struct LaunchSpec {
    pub id: String,
    pub generation: u64,
    pub node: PathBuf,
    pub host_script: PathBuf,
    pub workspace: String,
    pub data_dir: PathBuf,
    pub config_file: String,
    pub secrets_file: PathBuf,
    pub log_file: PathBuf,
    pub frame_ancestor: String,
    /// rg.exe shipped beside Fire Code, so search needs nothing downloaded at install.
    pub ripgrep: Option<PathBuf>,
    /// The vault key, written to the host's stdin and nowhere else.
    pub vault_key: String,
    pub credentials_file: PathBuf,
    /// Reach beyond the codebase (Settings); and the parallel file helper, when it is beside Fire Code.
    pub reach_anywhere: bool,
    pub fast_fs: Option<PathBuf>,
    /// The bundled qdrant.exe, for the host's local vector store (started on first need, shared per user).
    pub qdrant: Option<PathBuf>,
    /// Fire Code's environment (Settings → Environment): variables, and the whole PATH when folders are
    /// put in front of it. Applied before Fire Code's own variables, so neither can replace those.
    pub env: Vec<(String, String)>,
    pub path: Option<String>,
    /// An extra chat: the codebase's first chat runs its schedules, so a job runs once.
    pub no_schedules: bool,
    /// The last run of this chat stopped unexpectedly: the host continues the turn it was cut off in
    /// (`--resume-interrupted`, core's `agent/resume.ts`).
    pub resume_interrupted: bool,
    /// The other codebases, by mention name: readable, and `@name:path` in the composer.
    pub siblings: Vec<(String, String)>,
    /// The other codebases that are JupyterHub folders, by mention name, with their settings files:
    /// browsable read-only from this one (`hub_browse`), with the token named by its slot only.
    pub sibling_hubs: Vec<(String, PathBuf)>,
    /// Shared by the codebase's chats: who changed which file, for rollback. And this chat's name.
    pub change_ledger: PathBuf,
    /// The JupyterHub settings file, for a codebase that is hub folders.
    pub jupyter_hub: Option<PathBuf>,
    /// Python tool code approved on this machine, one file for every codebase: identical tools are reviewed once.
    pub approved_tools: PathBuf,
    /// One folder for every codebase's copies of bucket folders, so a tool approved once is approved
    /// in every codebase (the approval lives in the copied folder).
    pub mirror_dir: PathBuf,
    /// What every chat on this codebase shares: checkpoint objects, venv, index bookkeeping, instructions.
    pub codebase_dir: PathBuf,
    /// This codebase's own @name, so `@name:path` works in its own chats too.
    pub mention_name: String,
    pub chat_label: String,
    /// Monitoring is on: the agent gets the monitoring tools (`--monitoring`).
    pub monitoring: bool,
    /// This host is monitoring's executor: it runs the tools monitors name, and has no chat (`--monitor-executor`).
    pub monitor_executor: bool,
    /// Open the chat's session at once, with no page: an agentic workspace's chats are given work before anyone looks.
    pub eager_session: bool,
    /// More Python tool folders, read only (`--extra-tool-folder`): for the executor, every codebase's
    /// own, so a monitor can use a tool that lives in any codebase. Still approved per machine.
    pub extra_tool_folders: Vec<PathBuf>,
    /// Fire Open Code: serve Light Code's tools to OpenCode (`--opencode-tools`) with this token, given in the environment.
    pub opencode_token: Option<String>,
    /// One settings file for every codebase: what all their chats share (`--shared-cache-dir`) - uv, the created venv,
    /// the package check, the MCP servers' tool lists. None: each codebase keeps its own.
    pub shared_cache_dir: Option<PathBuf>,
    /// The preparing host (`--prepare <file>`): does what a chat's start does, writes the report there and exits.
    pub prepare: Option<PathBuf>,
    /// With `prepare`: the codebases whose own Python the preparing host also prepares (`--prepare-codebase`).
    pub prepare_codebases: Vec<String>,
}

pub fn launch(spec: LaunchSpec, send: impl Fn(HostEvent) + Send + Sync + 'static) -> Result<HostProcess, String> {
    fs::create_dir_all(&spec.data_dir).map_err(|e| format!("Could not create {}: {e}", spec.data_dir.display()))?;
    if !spec.host_script.is_file() {
        return Err(format!(
            "The Light Code host was not found at {}. Reinstall with npm i -g {}.",
            spec.host_script.display(),
            crate::edition::package()
        ));
    }

    let node = resolve_node(&spec.node);
    let mut command = Command::new(&node);
    command
        .arg(&spec.host_script)
        .arg("--workspace")
        .arg(&spec.workspace)
        .arg("--data-dir")
        .arg(&spec.data_dir)
        .arg("--config-file")
        .arg(&spec.config_file)
        .arg("--secrets-file")
        .arg(&spec.secrets_file)
        .arg("--secrets-key-stdin")
        // stdin stays open after the key: monitoring answers the agent there.
        .arg("--control-stdin")
        .arg("--credentials-file")
        .arg(&spec.credentials_file)
        .arg("--print-url")
        .arg("--no-open")
        .arg("--desktop-notify")
        // Long enough to survive a slow first paint; the link is single-use and never leaves Fire Code.
        .arg("--handoff-seconds")
        .arg("120")
        .arg("--allow-frame-ancestor")
        .arg(&spec.frame_ancestor)
        // Several chats may work in this folder at once: rollback restores only this chat's files,
        // and an edit made from a stale read is refused.
        .arg("--shared-workspace")
        .current_dir(&spec.workspace)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        // No console window flashing up per codebase.
        .creation_flags(CREATE_NO_WINDOW);
    if spec.reach_anywhere {
        command.arg("--reach-anywhere");
    }
    if spec.no_schedules {
        command.arg("--no-schedules");
    }
    if spec.resume_interrupted {
        command.arg("--resume-interrupted");
    }
    if spec.monitoring {
        command.arg("--monitoring");
    }
    if spec.eager_session && !spec.monitor_executor {
        command.arg("--eager-session");
    }
    if spec.monitor_executor {
        command.arg("--monitor-executor");
    }
    for folder in &spec.extra_tool_folders {
        command.arg("--extra-tool-folder").arg(folder);
    }
    if let Some(token) = &spec.opencode_token {
        command.arg("--opencode-tools").env("LIGHTCODE_TOOLS_TOKEN", token);
    }
    command.arg("--mirror-dir").arg(&spec.mirror_dir);
    command.arg("--codebase-dir").arg(&spec.codebase_dir);
    if let Some(dir) = &spec.shared_cache_dir {
        command.arg("--shared-cache-dir").arg(dir);
    }
    if let Some(file) = &spec.prepare {
        command.arg("--prepare").arg(file);
        for codebase in &spec.prepare_codebases {
            command.arg("--prepare-codebase").arg(codebase);
        }
    }
    command.arg("--approved-tools").arg(&spec.approved_tools);
    if let Some(file) = &spec.jupyter_hub {
        command.arg("--jupyter-hub").arg(file);
    }
    command.arg("--mention-name").arg(&spec.mention_name);
    command.arg("--change-ledger").arg(&spec.change_ledger).arg("--chat-label").arg(&spec.chat_label);
    for (name, path) in &spec.siblings {
        command.arg("--sibling").arg(format!("{name}={path}"));
    }
    for (name, file) in &spec.sibling_hubs {
        command.arg("--sibling-hub").arg(format!("{name}={}", file.display()));
    }
    if let Some(helper) = &spec.fast_fs {
        command.arg("--fast-fs").arg(helper);
    }
    if let Some(qdrant) = &spec.qdrant {
        command.arg("--qdrant").arg(qdrant);
    }
    for (name, value) in &spec.env {
        command.env(name, value);
    }
    if let Some(path) = &spec.path {
        // Windows names are case-insensitive, so this replaces "Path" as well.
        command.env("PATH", path);
    }
    if let Some(rg) = &spec.ripgrep {
        command.env("LIGHT_CODE_RIPGREP", rg);
    }
    // Windows' region, for naming the time zone in local times (core monitoring/localTime.ts).
    if let Some(region) = crate::system::home_region() {
        command.env("LIGHT_CODE_REGION", region);
    }
    // More of Node's background threads (file reads and name lookups share 4 by default, and one slow network path can
    // hold them all - reported as a chat taking minutes to load its skills and Python tools). Kept if already set.
    let pool_set = std::env::var_os("UV_THREADPOOL_SIZE").is_some() || spec.env.iter().any(|(name, _)| name.eq_ignore_ascii_case("UV_THREADPOOL_SIZE"));
    if !pool_set {
        command.env("UV_THREADPOOL_SIZE", "32");
    }

    let mut child = command.spawn().map_err(|e| {
        format!("Could not start Node ({}): {e}. Is Node.js installed and on PATH?", node.display())
    })?;

    // The key, first on stdin: not an argument (visible in the process list) and not a variable
    // (inherited by every command the agent runs). The pipe then stays open for monitoring's answers.
    let stdin = child.stdin.take().map(|mut stdin| {
        let _ = writeln!(stdin, "{}", spec.vault_key);
        let _ = stdin.flush();
        Arc::new(Mutex::new(stdin))
    });

    let job = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
    if job.is_null() {
        let _ = child.kill();
        return Err("Windows refused to create a job object for the agent process.".into());
    }
    unsafe {
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &limits as *const _ as *const _,
            std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        );
        let process = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, 0, child.id());
        if !process.is_null() {
            // Assigned before Node has finished starting, so everything it spawns is born inside.
            AssignProcessToJobObject(job, process);
            CloseHandle(process);
        }
    }

    let log = Arc::new(Mutex::new(open_log(&spec.log_file)));
    let tail = Arc::new(Mutex::new(Vec::<String>::new()));
    let send = Arc::new(send);

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let mut readers = Vec::new();
    if let Some(stdout) = stdout {
        let (log, tail, send, id, generation) = (log.clone(), tail.clone(), send.clone(), spec.id.clone(), spec.generation);
        readers.push(std::thread::spawn(move || {
            for line in lossy_lines(stdout) {
                if let Some(url) = line.strip_prefix("light-code-url: ") {
                    send(HostEvent::Url { id: id.clone(), generation, url: url.trim().to_string() });
                    // The URL carries a one-time token; it is not written to the log.
                    record(&log, &tail, "light-code-url: (launch link, not logged)");
                    continue;
                }
                if let Some(json) = line.strip_prefix("light-code-monitor: ") {
                    // Not logged: a fetch answer carries the monitored rows, which can be large.
                    if let Ok(payload) = serde_json::from_str::<serde_json::Value>(json) {
                        send(HostEvent::Monitor { id: id.clone(), generation, payload });
                    }
                    continue;
                }
                if let Some(json) = line.strip_prefix("light-code-opencode: ") {
                    if let Ok(payload) = serde_json::from_str::<serde_json::Value>(json) {
                        send(HostEvent::OpenCode { id: id.clone(), generation, payload });
                    }
                    record(&log, &tail, "light-code-opencode: (not logged)");
                    continue;
                }
                if let Some(json) = line.strip_prefix("light-code-notify: ") {
                    if let Ok(n) = serde_json::from_str::<NotifyLine>(json) {
                        send(HostEvent::Notify {
                            id: id.clone(),
                            message: n.message,
                            level: n.level.unwrap_or_else(|| "info".into()),
                            report_path: n.report_path,
                        });
                    }
                }
                record(&log, &tail, &line);
            }
        }));
    }
    if let Some(stderr) = stderr {
        let (log, tail) = (log.clone(), tail.clone());
        readers.push(std::thread::spawn(move || {
            for line in lossy_lines(stderr) {
                record(&log, &tail, &line);
            }
        }));
    }

    {
        let (send, id, generation, tail) = (send.clone(), spec.id.clone(), spec.generation, tail.clone());
        std::thread::spawn(move || {
            let status = child.wait().ok();
            /*
             * The exit is the process ending, not its pipes closing: a process it started that kept a copy of its
             * output open would hold them open after it is gone, and the exit was then never reported (a preparing
             * host shown as "Preparing" for good). Its last lines get two seconds to arrive.
             */
            let (done, finished) = std::sync::mpsc::channel::<()>();
            let count = readers.len();
            for reader in readers {
                let done = done.clone();
                std::thread::spawn(move || {
                    let _ = reader.join();
                    let _ = done.send(());
                });
            }
            let until = std::time::Instant::now() + std::time::Duration::from_secs(2);
            for _ in 0..count {
                let left = until.saturating_duration_since(std::time::Instant::now());
                if finished.recv_timeout(left).is_err() {
                    break;
                }
            }
            let tail = tail.lock().map(|t| t.join("\n")).unwrap_or_default();
            send(HostEvent::Exited { id, generation, code: status.and_then(|s| s.code()), tail });
        });
    }

    Ok(HostProcess { job, stdin })
}

fn open_log(file: &PathBuf) -> Option<File> {
    if let Some(parent) = file.parent() {
        let _ = fs::create_dir_all(parent);
    }
    // One run per file: the previous run's log is kept beside it, so a crash and its restart can
    // both be read.
    let _ = fs::rename(file, file.with_extension("previous.log"));
    OpenOptions::new().create(true).write(true).truncate(true).open(file).ok()
}

/**
 * The host's output, a line at a time, **never stopping on a byte that is not UTF-8**. `lines()` returns an error
 * for such a line and `map_while(Result::ok)` then ended the reader thread for good: nothing read the pipe again, so the
 * host's next writes filled it and blocked, or failed once the read end closed - an agent that froze or died for no
 * reason anyone could see. A Windows program's output in the local code page is enough to cause it. Read as bytes,
 * decoded lossily, with a trailing CR dropped.
 */
fn lossy_lines<R: std::io::Read>(reader: R) -> impl Iterator<Item = String> {
    BufReader::new(reader).split(b'\n').map_while(Result::ok).map(|mut bytes| {
        if bytes.last() == Some(&b'\r') {
            bytes.pop();
        }
        String::from_utf8_lossy(&bytes).into_owned()
    })
}

/**
 * `node.exe` resolved on **Fire Code's own** PATH, to an absolute path. Given a bare name, Windows Rust looks it up on
 * the child's PATH when the command sets one - and Fire Code sets one whenever Settings -> Environment adds folders or a
 * startup script changes PATH, so a folder that happens to carry its own (older) node.exe silently changed which Node
 * ran the agent. Anything that is already a path is used as given.
 */
pub fn resolve_node(node: &std::path::Path) -> PathBuf {
    if node.components().count() > 1 || node.is_absolute() {
        return node.to_path_buf();
    }
    let Some(path) = std::env::var_os("PATH") else { return node.to_path_buf() };
    for dir in std::env::split_paths(&path) {
        let candidate = dir.join(node);
        if candidate.is_file() {
            return candidate;
        }
    }
    node.to_path_buf()
}

fn record(log: &Arc<Mutex<Option<File>>>, tail: &Arc<Mutex<Vec<String>>>, line: &str) {
    // The host's banner repeats the launch link for a person to paste. Its token is single-use,
    // but it is still a credential until spent, and a log is the last place it should sit.
    let redacted;
    let line = if let Some(at) = line.find("#t=") {
        redacted = format!("{}#t=(redacted)", &line[..at]);
        redacted.as_str()
    } else {
        line
    };
    if let Ok(mut guard) = log.lock() {
        if let Some(file) = guard.as_mut() {
            let _ = writeln!(file, "{line}");
        }
    }
    if let Ok(mut t) = tail.lock() {
        t.push(line.to_string());
        if t.len() > 40 {
            // The host's first line (Node's version, path and heap limit) stays at the top: it is what a report of the
            // agent stopping most needs, and it was the first line to fall out of the tail.
            let pinned = t.first().map(|first| first.starts_with("[diagnostics] node ")).unwrap_or(false);
            t.remove(if pinned { 1 } else { 0 });
        }
    }
}

fn job_memory(job: HANDLE) -> u64 {
    // Header (two u32) followed by up to 255 process ids.
    #[repr(C)]
    struct PidList {
        assigned: u32,
        in_list: u32,
        ids: [usize; 256],
    }
    let mut list: PidList = unsafe { std::mem::zeroed() };
    let ok = unsafe {
        QueryInformationJobObject(
            job,
            JobObjectBasicProcessIdList,
            &mut list as *mut _ as *mut _,
            std::mem::size_of::<PidList>() as u32,
            std::ptr::null_mut(),
        )
    };
    if ok == 0 {
        return 0;
    }
    let mut total = 0u64;
    for &pid in list.ids.iter().take(list.in_list as usize) {
        unsafe {
            let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid as u32);
            if process.is_null() {
                continue;
            }
            total += private_memory(process);
            CloseHandle(process);
        }
    }
    total
}

/// What Task Manager's Memory column shows for a process: its private working set (pages only it uses, in RAM).
/// The plain working set also counts DLL pages every process shares, which added up overstates; Windows before
/// 10 1809 has no private figure, and the plain one stands in.
unsafe fn private_memory(process: HANDLE) -> u64 {
    let mut ex2: PROCESS_MEMORY_COUNTERS_EX2 = std::mem::zeroed();
    ex2.cb = std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX2>() as u32;
    if K32GetProcessMemoryInfo(process, &mut ex2 as *mut _ as *mut PROCESS_MEMORY_COUNTERS, ex2.cb) != 0 && ex2.PrivateWorkingSetSize > 0 {
        return ex2.PrivateWorkingSetSize as u64;
    }
    let mut counters: PROCESS_MEMORY_COUNTERS = std::mem::zeroed();
    counters.cb = std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
    if K32GetProcessMemoryInfo(process, &mut counters, counters.cb) != 0 {
        counters.WorkingSetSize as u64
    } else {
        0
    }
}

/// Everything Fire Code is using: itself and every process under it - the window's web pages (WebView2), each chat's
/// host and what it started, the MCP keeper and its servers. The per-codebase figures count only their own job, so
/// their sum left out the window and the keeper (reported: 3 GB shown, 4 GB freed on closing).
pub fn tree_memory() -> u64 {
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot.is_null() || snapshot as isize == -1 {
            return 0;
        }
        let mut parents: Vec<(u32, u32)> = Vec::new();
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        if Process32FirstW(snapshot, &mut entry) != 0 {
            loop {
                parents.push((entry.th32ProcessID, entry.th32ParentProcessID));
                if Process32NextW(snapshot, &mut entry) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snapshot);
        let ours = tree_of(std::process::id(), &parents);
        let mut total = 0u64;
        for pid in ours {
            let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if process.is_null() {
                continue;
            }
            total += private_memory(process);
            CloseHandle(process);
        }
        total
    }
}

/// A process and all its descendants, from (pid, parent) pairs. Each id once, so a recycled id cannot loop.
fn tree_of(root: u32, parents: &[(u32, u32)]) -> Vec<u32> {
    let mut found = vec![root];
    let mut next = 0;
    while next < found.len() {
        let parent = found[next];
        next += 1;
        for &(pid, of) in parents {
            if of == parent && pid != parent && !found.contains(&pid) {
                found.push(pid);
            }
        }
    }
    found
}

#[cfg(test)]
mod tree_tests {
    #[test]
    fn a_tree_is_the_root_and_everything_under_it_once() {
        let parents = [(10, 1), (20, 10), (21, 10), (30, 20), (40, 2), (10, 30)];
        let mut tree = super::tree_of(10, &parents);
        tree.sort();
        assert_eq!(tree, vec![10, 20, 21, 30]);
    }

    #[test]
    fn this_process_is_measured() {
        assert!(super::tree_memory() > 0);
    }
}

/// How many crashed runs' logs are kept per chat. Each is one run, so this is plenty to compare.
const CRASH_LOGS_KEPT: usize = 10;

/// Keeps a crashed run's log under its own name, beside the live one.
///
/// Reported from real use: the agent stopped often and its log showed only startup lines. `open_log`
/// moves the last run to `host.previous.log` on every start, so after one Restart the crash was in a
/// file nobody thought to open, and after two it was gone. A copy in `crashes/` survives restarts;
/// the newest `CRASH_LOGS_KEPT` are kept.
pub fn keep_crash_log(log_file: &std::path::Path) -> Option<PathBuf> {
    let dir = log_file.parent()?.join("crashes");
    fs::create_dir_all(&dir).ok()?;
    let target = dir.join(format!("host-{}.log", utc_stamp(std::time::SystemTime::now())));
    fs::copy(log_file, &target).ok()?;
    let mut kept: Vec<PathBuf> = fs::read_dir(&dir)
        .ok()?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().map(|x| x == "log").unwrap_or(false))
        .collect();
    // The stamp sorts as text, oldest first.
    kept.sort();
    let excess = kept.len().saturating_sub(CRASH_LOGS_KEPT);
    for old in kept.into_iter().take(excess) {
        let _ = fs::remove_file(old);
    }
    Some(target)
}

/// A Node diagnostic report written in the last two minutes, if any: the host asks Node for one on a
/// fatal error (`crashDiagnostics.ts`), and an out-of-memory stop leaves nothing else.
pub fn recent_crash_report(data_dir: &std::path::Path) -> Option<PathBuf> {
    let dir = data_dir.join("crash-reports");
    let now = std::time::SystemTime::now();
    fs::read_dir(dir)
        .ok()?
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let modified = e.metadata().ok()?.modified().ok()?;
            let age = now.duration_since(modified).unwrap_or_default();
            (age.as_secs() <= 120).then(|| (modified, e.path()))
        })
        .max_by_key(|(modified, _)| *modified)
        .map(|(_, path)| path)
}

/// The exit code in words. Windows reports a native crash as an NTSTATUS, which reads as a large
/// negative number and says nothing to anybody.
pub fn describe_exit(code: Option<i32>) -> String {
    match code {
        None => "It ended without an exit code: something outside it ended the process (for example antivirus or Task Manager).".into(),
        Some(0) => "It exited normally (code 0) without being asked to stop.".into(),
        Some(1) => "It stopped with an error (code 1); the lines below should name it.".into(),
        Some(3) | Some(134) => "It aborted (code 3/134) - usually Node running out of memory; look for \"heap out of memory\" below.".into(),
        Some(c) => match c as u32 {
            0xC000_0409 => "It aborted (0xC0000409) - usually Node running out of memory; look for \"heap out of memory\" below.".into(),
            0xC000_0005 => "It crashed in native code (0xC0000005, access violation) - not an error Light Code raised.".into(),
            0xC000_00FD => "It ran out of stack (0xC00000FD, stack overflow).".into(),
            0xC000_0017 | 0xC000_012D => "Windows could not give it more memory (out of memory / commit limit).".into(),
            0xC000_013A => "It was ended by Ctrl+C or a console close (0xC000013A).".into(),
            0x4001_0004 => "It was ended by Windows logging off or shutting down (0x40010004).".into(),
            1..=255 => format!("It exited with code {c}."),
            u => format!("It ended with code 0x{u:08X}."),
        },
    }
}

/// `YYYYMMDD-HHMMSS` in UTC, from the clock alone (no date crate on the pinned toolchain).
fn utc_stamp(at: std::time::SystemTime) -> String {
    let secs = at.duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let (days, rest) = ((secs / 86_400) as i64, secs % 86_400);
    // Howard Hinnant's civil_from_days.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}{month:02}{day:02}-{:02}{:02}{:02}", rest / 3600, rest % 3600 / 60, rest % 60)
}

#[cfg(test)]
mod crash_tests {
    use super::*;

    #[test]
    fn stamps_are_utc_dates() {
        let at = std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_793_966_400 + 3_723);
        assert_eq!(utc_stamp(at), "20261106-130203");
        assert_eq!(utc_stamp(std::time::UNIX_EPOCH), "19700101-000000");
    }

    #[test]
    fn exit_codes_are_named() {
        assert!(describe_exit(Some(0xC000_0409u32 as i32)).contains("out of memory"));
        assert!(describe_exit(Some(0xC000_0005u32 as i32)).contains("access violation"));
        assert!(describe_exit(None).contains("outside"));
        assert_eq!(describe_exit(Some(7)), "It exited with code 7.");
    }

    #[test]
    fn a_crash_log_survives_restarts_and_only_the_newest_are_kept() {
        let dir = std::env::temp_dir().join(format!("fire-crash-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("crashes")).unwrap();
        for i in 0..CRASH_LOGS_KEPT + 3 {
            fs::write(dir.join("crashes").join(format!("host-20000101-0000{i:02}.log")), "old").unwrap();
        }
        let log = dir.join("host.log");
        fs::write(&log, "FATAL ERROR: heap out of memory").unwrap();
        let kept = keep_crash_log(&log).unwrap();
        assert_eq!(fs::read_to_string(&kept).unwrap(), "FATAL ERROR: heap out of memory");
        assert_eq!(fs::read_dir(dir.join("crashes")).unwrap().count(), CRASH_LOGS_KEPT);
        assert!(kept.exists(), "the newest is never the one pruned");
        let _ = fs::remove_dir_all(&dir);
    }
}

#[cfg(test)]
mod reader_tests {
    use super::*;

    #[test]
    fn a_line_that_is_not_utf8_does_not_stop_the_reader() {
        // "caf\xe9" is "café" in Windows-1252 - what a Windows program in the local code page writes.
        let output: &[u8] = b"first\r\ncaf\xe9 au lait\r\nlight-code-url: http://127.0.0.1:1/\nlast";
        let lines: Vec<String> = lossy_lines(output).collect();
        assert_eq!(lines.len(), 4, "every line after the bad one is still read");
        assert_eq!(lines[0], "first");
        assert!(lines[1].starts_with("caf") && lines[1].ends_with(" au lait"));
        assert_eq!(lines[2], "light-code-url: http://127.0.0.1:1/");
        assert_eq!(lines[3], "last");
        // What the old reader did: stopped at the bad line and never read the launch link.
        let old: Vec<String> = BufReader::new(output).lines().map_while(Result::ok).collect();
        assert_eq!(old, vec!["first".to_string()]);
    }

    #[test]
    fn node_is_resolved_on_fire_codes_own_path() {
        let resolved = resolve_node(std::path::Path::new("cmd.exe"));
        assert!(resolved.is_absolute(), "found on PATH: {}", resolved.display());
        let given = std::path::Path::new(r"C:\tools\node\node.exe");
        assert_eq!(resolve_node(given), given.to_path_buf());
    }
}

/// A Windows job holding one child and everything it starts - a test run's Python, and whatever the tests
/// spawn. Terminated as a whole on Stop or timeout; KILL_ON_JOB_CLOSE ends the tree if Fire Code goes.
pub struct Job(HANDLE);

// Only thread-safe kernel calls are made on the handle.
unsafe impl Send for Job {}
unsafe impl Sync for Job {}

impl Job {
    pub fn for_child(child: &std::process::Child) -> Option<Job> {
        let job = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
        if job.is_null() {
            return None;
        }
        unsafe {
            let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &limits as *const _ as *const _,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            let process = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, 0, child.id());
            if !process.is_null() {
                AssignProcessToJobObject(job, process);
                CloseHandle(process);
            }
        }
        Some(Job(job))
    }

    pub fn terminate(&self) {
        unsafe {
            TerminateJobObject(self.0, 1);
        }
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        unsafe {
            TerminateJobObject(self.0, 1);
            CloseHandle(self.0);
        }
    }
}
