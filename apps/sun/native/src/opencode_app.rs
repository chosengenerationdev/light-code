//! Fire Open Code's chats: the user's own OpenCode in a terminal tab (docs/fire-open-code.md).
//!
//! Each chat still has its Light Code host - it serves our tools to OpenCode and holds the approval cards, plans and
//! settings in a side panel - but what the tab shows is OpenCode's own TUI, run in a Windows pseudoconsole (`pty.rs`)
//! and drawn by xterm.js. The host writes the layered `opencode.json` into our data folder and says, on a
//! `light-code-opencode:` line, how to start OpenCode on it; nothing here writes the user's OpenCode setup.

use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use wry::WebView;

use crate::{pty, send, system, App, UserEvent};

/// A random token for one start of one chat's host: the relay OpenCode starts presents it to that host.
pub fn new_token() -> String {
    use aes_gcm::aead::rand_core::RngCore;
    let mut bytes = [0u8; 24];
    aes_gcm::aead::OsRng.fill_bytes(&mut bytes);
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// A port nothing is listening on, for OpenCode's own server (`--port`). Asked of Windows, then released.
fn free_port() -> Option<u16> {
    std::net::TcpListener::bind(("127.0.0.1", 0)).ok().and_then(|l| l.local_addr().ok()).map(|a| a.port())
}

/// OpenCode 2's own server for one tab: `opencode serve` on loopback, with no window, its output in the chat's
/// folder (`opencode-server.log`) for when it does not come up, and in the host's job so it ends with the chat.
fn spawn_server(
    program: &Path,
    port: u16,
    env: &[(String, String)],
    workspace: &Path,
    job: Option<windows_sys::Win32::Foundation::HANDLE>,
    log: &Path,
) -> std::io::Result<std::process::Child> {
    use std::os::windows::process::CommandExt;
    let out = std::fs::File::create(log)?;
    let err = out.try_clone()?;
    let mut command = std::process::Command::new(program);
    command
        .args(["serve", "--hostname", "127.0.0.1", "--port", &port.to_string()])
        .current_dir(workspace)
        .envs(env.iter().map(|(k, v)| (k.as_str(), v.as_str())))
        .stdin(std::process::Stdio::null())
        .stdout(out)
        .stderr(err)
        .creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    let child = command.spawn()?;
    if let Some(job) = job {
        use std::os::windows::io::AsRawHandle;
        unsafe {
            windows_sys::Win32::System::JobObjects::AssignProcessToJobObject(job, child.as_raw_handle() as windows_sys::Win32::Foundation::HANDLE);
        }
    }
    Ok(child)
}

/// `opencode --version`, as printed ("opencode v2.5.1", "1.19.6"); `None` when it does not answer in 20 seconds.
pub(crate) fn opencode_version(program: &Path) -> Option<String> {
    use std::os::windows::process::CommandExt;
    let mut child = std::process::Command::new(program)
        .arg("--version")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .creation_flags(0x0800_0000)
        .spawn()
        .ok()?;
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(20);
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if std::time::Instant::now() < deadline => std::thread::sleep(std::time::Duration::from_millis(100)),
            _ => {
                let _ = child.kill();
                return None;
            }
        }
    }
    let mut out = String::new();
    std::io::Read::read_to_string(child.stdout.as_mut()?, &mut out).ok()?;
    let line = out.lines().map(str::trim).find(|l| !l.is_empty())?.to_string();
    Some(line)
}

/// What the host said when the layer was ready.
struct Ready {
    opencode: Option<PathBuf>,
    env: Vec<(String, String)>,
    /// Extra arguments for OpenCode: the model (`-m provider/model`) and the session to carry on (`-s id`).
    args: Vec<String>,
    /// Replace a terminal already running (the environment or the model changed); otherwise one already running stays.
    restart: bool,
    /// The OpenCode's major version, as the host found it. 2.x has no `--port`: its screen connects (`--server`) to a
    /// private `opencode serve` the tab starts, with the password the host put in `env` (`OPENCODE_PASSWORD`).
    api: u8,
}

/// OpenCode 2: how to start the terminal screen on the tab's own server. Kept while that server runs: the screen is
/// started only when the terminal is looked at - the web page needs only the server, and a screen nobody sees cost
/// some 200 MB a chat and slowed its start.
#[derive(Clone)]
pub(crate) struct PendingTui {
    program: PathBuf,
    env: Vec<(String, String)>,
    workspace: PathBuf,
}

/// Ends the tab's private OpenCode 2 server, if one runs (its screen is ended by dropping the terminal).
pub(crate) fn stop_server(rt: &mut crate::Runtime) {
    rt.opencode_pending = None;
    rt.opencode_screen = None;
    if let Some(mut child) = rt.opencode_server.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// OpenCode 2's server for this tab has ended by itself. Its port is tried as well, because a launcher may end and leave
/// the server running - loopback answers at once when it is up, and this is asked only once the process is gone.
pub(crate) fn server_gone(rt: &mut crate::Runtime) -> bool {
    if rt.opencode_screen.is_none() {
        return false; // still starting: that has its own limit
    }
    let ended = rt.opencode_server.as_mut().is_some_and(|child| matches!(child.try_wait(), Ok(Some(_))));
    let Some(port) = rt.opencode_port.filter(|_| ended) else { return false };
    std::net::TcpStream::connect_timeout(&std::net::SocketAddr::from(([127, 0, 0, 1], port)), std::time::Duration::from_millis(200)).is_err()
}

/// Arguments the host may ask OpenCode to be started with. Only these two options, each with one value that cannot
/// itself be an option - the line comes from our own host, but nothing on it becomes a free-form command line.
fn safe_args(args: Option<&Value>) -> Vec<String> {
    let list: Vec<&str> = args.and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
    let mut out = Vec::new();
    for pair in list.chunks(2) {
        if let [flag, value] = pair {
            let flag_ok = matches!(*flag, "-m" | "-s");
            let value_ok = !value.starts_with('-') && !value.is_empty() && value.len() < 300 && !value.chars().any(char::is_control);
            if flag_ok && value_ok {
                out.push(flag.to_string());
                out.push(value.to_string());
            }
        }
    }
    out
}

fn read_ready(payload: &Value) -> Option<Ready> {
    let ready = payload.get("ready")?;
    let opencode = ready.get("opencode").and_then(Value::as_str).map(PathBuf::from).filter(|p| p.is_file());
    let env = ready
        .get("env")
        .and_then(Value::as_object)
        .map(|vars| vars.iter().filter_map(|(k, v)| v.as_str().map(|v| (k.clone(), v.to_string()))).collect())
        .unwrap_or_default();
    let args = safe_args(ready.get("args"));
    let restart = ready.get("restart").and_then(Value::as_bool).unwrap_or(false);
    let api = if ready.get("api").and_then(Value::as_u64) == Some(2) { 2 } else { 1 };
    Some(Ready { opencode, env, args, restart, api })
}

/// A path the host may send for the web page: on the tab's own server, nothing that could leave it.
fn web_path_ok(path: &str) -> bool {
    path.starts_with('/') && !path.starts_with("//") && path.len() < 600 && path.chars().all(|c| c.is_ascii_alphanumeric() || "/-_.~%".contains(c))
}

/// The folder as OpenCode is given it: drive letter in capitals, the form the host uses too (core `openCodeFolder`).
/// OpenCode keys a project by the folder's text, so `d:\x` from one side and `D:\x` from the other opened the project
/// twice in one server - two of every MCP connection, file watcher and language server (measured, Fire Open Code 0.3.16).
pub(crate) fn opencode_folder(folder: &str) -> String {
    let mut chars = folder.chars();
    match (chars.next(), chars.next()) {
        (Some(drive), Some(':')) if drive.is_ascii_lowercase() => format!("{}{}", drive.to_ascii_uppercase(), &folder[1..]),
        _ => folder.to_string(),
    }
}

/// OpenCode 2's web page on the tab's private server. The app reads `auth_token` (base64 of `opencode:<password>`,
/// as its own pairing links carry it) and takes it out of the address once read. Loopback only.
fn web_url(port: u16, password: &str, path: &str) -> String {
    let token = system::base64_encode(format!("opencode:{password}").as_bytes());
    let token: String = token.chars().map(|c| match c { '+' => "%2B".to_string(), '/' => "%2F".to_string(), '=' => "%3D".to_string(), c => c.to_string() }).collect();
    format!("http://127.0.0.1:{port}{path}?auth_token={token}")
}

/// Bytes for the terminal as the page receives them: base64, so any byte the program writes arrives unchanged.
fn terminal_message(id: &str, data: &[u8]) -> Value {
    json!({ "type": "pty", "id": id, "data": system::base64_encode(data) })
}

impl App {
    /// A `light-code-opencode:` line from a chat's host.
    pub(crate) fn opencode_line(&mut self, id: &str, generation: u64, payload: Value, webview: &WebView) {
        let Some(rt) = self.runtime.get(id) else { return };
        if rt.generation != generation {
            return;
        }
        if let Some(tool) = payload.get("approval").and_then(Value::as_str) {
            // One of our tools waits for a yes: the side panel holds the card. The tab is marked, as for any approval.
            send(webview, json!({ "type": "opencodeApproval", "id": id, "tool": tool }));
            // Not looking at it: a notification, and a click brings this chat up with the panel open.
            if !self.focused || self.active.as_deref() != Some(id) {
                let name = self.state.project(id).map(|p| p.name.clone()).unwrap_or_default();
                let (proxy, key) = (self.proxy.clone(), id.to_string());
                system::notify(
                    &name,
                    "A Fire Code tool is waiting for your approval.",
                    Some(tool),
                    &self.icon_file,
                    &[],
                    move |action| {
                        let _ = proxy.send_event(UserEvent::Toast { id: key.clone(), action });
                    },
                );
            }
            return;
        }
        if let Some(link) = payload.get("strategyWindow").and_then(Value::as_str) {
            // The Strategy window, on a one-time link to this chat's own host - never another address.
            let own = rt.url.as_deref().and_then(crate::loopback_origin);
            if own.is_some() && crate::loopback_origin(link) == own {
                self.strategy_open.push((id.to_string(), link.to_string()));
            }
            return;
        }
        if let Some(terminal) = payload.get("terminal") {
            // The terminal was asked for: the screen starts on the conversation the host names.
            let args = safe_args(terminal.get("args"));
            self.open_screen(id, args, webview);
            return;
        }
        if let Some(web) = payload.get("web") {
            let reply = match (web.get("path").and_then(Value::as_str), rt.opencode_port, rt.opencode_password.as_deref()) {
                (Some(path), Some(port), Some(password)) if web_path_ok(path) => {
                    json!({ "type": "opencodeWeb", "id": id, "url": web_url(port, password, path) })
                }
                _ => {
                    let text = web.get("error").and_then(Value::as_str).unwrap_or("OpenCode's web page is not available in this tab.");
                    json!({ "type": "opencodeWeb", "id": id, "error": text })
                }
            };
            send(webview, reply);
            return;
        }
        if let Some(reason) = payload.get("failed").and_then(Value::as_str) {
            let text = format!("Fire Code's tools could not be prepared for OpenCode: {reason}");
            send(webview, terminal_message(id, format!("\r\n\x1b[31m{text}\x1b[0m\r\n").as_bytes()));
            return;
        }
        let Some(ready) = read_ready(&payload) else { return };
        // Said by the host in words (which provider or server, and where to enter the key); shown once per start.
        if let Some(text) = payload.pointer("/ready/missingText").and_then(Value::as_str).filter(|t| !t.is_empty()) {
            // Once per codebase while Fire Open Code runs: every chat on it starts with the same settings.
            let key = format!("{}\u{0}{text}", crate::state::project_of(id));
            if !ready.restart && self.opencode_notices.insert(key) {
                let name = self.state.project(id).map(|p| p.name.clone()).unwrap_or_default();
                send(webview, json!({ "type": "notice", "level": "error", "text": format!("{name}: {text}") }));
            }
        }
        if let Some(rt) = self.runtime.get_mut(id) {
            if rt.pty.is_some() || rt.opencode_screen.is_some() {
                if !ready.restart {
                    return;
                }
                // Ending it is enough: its exit arrives under an older serial and is ignored.
                rt.pty = None;
                rt.opencode_port = None;
            } else if rt.opencode_pending.is_some() && !ready.restart {
                // OpenCode 2 is still coming up: the screen starts when its server answers.
                return;
            }
            stop_server(rt);
        }
        self.start_terminal(id, ready, webview);
    }

    fn start_terminal(&mut self, id: &str, ready: Ready, webview: &WebView) {
        let workspace = match self.state.chat_folder(id).or_else(|| self.state.project(id).map(|p| p.path.clone())) {
            Some(folder) => PathBuf::from(opencode_folder(&folder)),
            None => return,
        };
        let server_log = self.paths.project_dir(id).join("opencode-server.log");
        let Some(rt) = self.runtime.get_mut(id) else { return };
        let Some(program) = ready.opencode.or_else(pty::find_opencode) else {
            let text = "OpenCode was not found. Install it as you normally would (npm i -g @opencode/cli for OpenCode 2, \
                        npm i -g opencode-ai for 1.x), or choose its program in Settings > OpenCode, then press Restart. \
                        Fire Open Code uses the OpenCode you have; it does not bring one.";
            send(webview, terminal_message(id, format!("\r\n\x1b[33m{text}\x1b[0m\r\n").as_bytes()));
            return;
        };
        stop_server(rt);
        let port = free_port();
        rt.opencode_port = port;
        rt.pty_serial += 1;
        let generation = rt.pty_serial;
        if ready.api != 2 {
            // OpenCode 1.x serves its API beside the TUI on the port it is given.
            let mut args: Vec<String> = port.map(|p| vec!["--port".to_string(), p.to_string()]).unwrap_or_default();
            args.extend(ready.args);
            self.spawn_tui(id, generation, &program, args, &ready.env, &workspace, webview);
            return;
        }
        // OpenCode 2: no --port. A private server for this tab (never the user's background service, which would not
        // see our layer), then the screen connected to it. Both are in the host's job, so they end with the chat.
        let Some(port) = port else {
            send(webview, terminal_message(id, b"\r\n\x1b[31mNo free port for OpenCode's server.\x1b[0m\r\n"));
            return;
        };
        rt.opencode_password = ready.env.iter().find(|(k, _)| k == "OPENCODE_PASSWORD").map(|(_, v)| v.clone());
        match spawn_server(&program, port, &ready.env, &workspace, rt.process.as_ref().map(|p| p.job()), &server_log) {
            Ok(child) => rt.opencode_server = Some(child),
            Err(error) => {
                send(webview, terminal_message(id, format!("\r\n\x1b[31mOpenCode's server could not be started: {error}\x1b[0m\r\n").as_bytes()));
                return;
            }
        }
        rt.opencode_pending = Some(PendingTui { program, env: ready.env, workspace });
        send(webview, terminal_message(id, b"\r\n\x1b[90mStarting OpenCode's server...\x1b[0m\r\n"));
        let (proxy, key) = (self.proxy.clone(), id.to_string());
        std::thread::spawn(move || {
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(90);
            let mut up = false;
            while std::time::Instant::now() < deadline {
                if std::net::TcpStream::connect_timeout(&std::net::SocketAddr::from(([127, 0, 0, 1], port)), std::time::Duration::from_millis(500)).is_ok() {
                    up = true;
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(60));
            }
            let _ = proxy.send_event(UserEvent::OpenCodeServerUp { id: key, generation, up });
        });
    }

    /// OpenCode 2: the tab's server answers (or never did) - tell the host where it is, and the page that it can show
    /// its web page or ask for the terminal.
    pub(crate) fn opencode_server_up(&mut self, id: &str, generation: u64, up: bool, webview: &WebView) {
        let Some(rt) = self.runtime.get_mut(id) else { return };
        if rt.pty_serial != generation {
            return;
        }
        let Some(pending) = rt.opencode_pending.take() else { return };
        if !up {
            let log = self.paths.project_dir(id).join("opencode-server.log");
            let text = format!("OpenCode's server did not answer within 90 seconds. What it wrote is in {}. Press Restart to try again.", log.display());
            send(webview, terminal_message(id, format!("\r\n\x1b[31m{text}\x1b[0m\r\n").as_bytes()));
            if let Some(rt) = self.runtime.get_mut(id) {
                stop_server(rt);
            }
            return;
        }
        rt.opencode_screen = Some(pending);
        if let (Some(port), Some(process)) = (rt.opencode_port, rt.process.as_ref()) {
            process.send_line(&json!({ "type": "opencode", "op": "attach", "port": port }));
        }
        send(webview, json!({ "type": "opencodeUp", "id": id }));
    }

    /// The tab shows the terminal: start OpenCode 2's screen on the server already running, unless it runs. The host is
    /// asked first which conversation it should open.
    pub(crate) fn pty_open(&mut self, id: &str) {
        let Some(rt) = self.runtime.get(id) else { return };
        if rt.pty.is_some() || rt.opencode_screen.is_none() {
            return;
        }
        if let Some(process) = &rt.process {
            process.send_line(&json!({ "type": "opencode", "op": "terminal" }));
        }
    }

    fn open_screen(&mut self, id: &str, session: Vec<String>, webview: &WebView) {
        let Some(rt) = self.runtime.get_mut(id) else { return };
        if rt.pty.is_some() {
            return;
        }
        let (Some(screen), Some(port)) = (rt.opencode_screen.clone(), rt.opencode_port) else { return };
        rt.pty_serial += 1;
        let generation = rt.pty_serial;
        let mut args = vec!["--server".to_string(), format!("http://127.0.0.1:{port}")];
        args.extend(session);
        self.spawn_tui(id, generation, &screen.program, args, &screen.env, &screen.workspace, webview);
    }

    #[allow(clippy::too_many_arguments)]
    fn spawn_tui(&mut self, id: &str, generation: u64, program: &Path, args: Vec<String>, env: &[(String, String)], workspace: &Path, webview: &WebView) {
        let Some(rt) = self.runtime.get_mut(id) else { return };
        let job = rt.process.as_ref().map(|p| p.job());
        let (cols, rows) = rt.pty_size;
        let (out_proxy, exit_proxy, out_id, exit_id) = (self.proxy.clone(), self.proxy.clone(), id.to_string(), id.to_string());
        let started = pty::Pty::spawn(
            program,
            &args,
            workspace,
            env,
            cols,
            rows,
            job,
            move |data| {
                let _ = out_proxy.send_event(UserEvent::PtyOut { id: out_id.clone(), generation, data });
            },
            move |code| {
                let _ = exit_proxy.send_event(UserEvent::PtyExit { id: exit_id, generation, code });
            },
        );
        match started {
            Ok(terminal) => {
                rt.pty = Some(terminal);
                // OpenCode 1.x: the host talks to OpenCode's own server from here on - config reloads, the plan panel,
                // handoff. 2.x was attached when its server answered.
                if let (None, Some(port), Some(process)) = (&rt.opencode_screen, rt.opencode_port, rt.process.as_ref()) {
                    process.send_line(&json!({ "type": "opencode", "op": "attach", "port": port }));
                }
                send(webview, json!({ "type": "ptyStarted", "id": id }));
            }
            Err(error) => {
                send(webview, terminal_message(id, format!("\r\n\x1b[31mOpenCode could not be started: {error}\x1b[0m\r\n").as_bytes()));
            }
        }
    }

    pub(crate) fn pty_output(&mut self, id: &str, generation: u64, data: &[u8], webview: &WebView) {
        let Some(rt) = self.runtime.get_mut(id) else { return };
        if rt.pty_serial != generation {
            return;
        }
        rt.last_activity = std::time::Instant::now();
        send(webview, terminal_message(id, data));
    }

    pub(crate) fn pty_exited(&mut self, id: &str, generation: u64, code: u32, webview: &WebView) {
        let Some(rt) = self.runtime.get_mut(id) else { return };
        if rt.pty_serial != generation {
            return;
        }
        rt.pty = None;
        // OpenCode 2: only its screen was quit. Its server stays - the tab's web page is on it.
        if rt.opencode_screen.is_none() {
            rt.opencode_port = None;
        }
        send(webview, json!({ "type": "ptyExited", "id": id, "code": code }));
        self.opencode_ended(id, code);
    }

    pub(crate) fn pty_input(&mut self, id: &str, data: &str) {
        if let Some(terminal) = self.runtime.get(id).and_then(|rt| rt.pty.as_ref()) {
            terminal.write(data.as_bytes());
        }
    }

    pub(crate) fn pty_resize(&mut self, id: &str, cols: i16, rows: i16) {
        let Some(rt) = self.runtime.get_mut(id) else { return };
        let size = (cols.clamp(20, 1000), rows.clamp(5, 500));
        rt.pty_size = size;
        if let Some(terminal) = &rt.pty {
            terminal.resize(size.0, size.1);
        }
    }

    /// Fire Code's codebases this window could take - those not here yet - for "Use my Fire Code codebases".
    /// Nothing when this is not Fire Open Code or Fire Code is not set up for this user.
    pub(crate) fn fire_code_offer(&self) -> Value {
        let Some(root) = crate::edition::fire_code_root() else { return Value::Null };
        let theirs = crate::state::State::load(&crate::state::Paths { root });
        let offer: Vec<Value> = theirs
            .projects
            .iter()
            .filter(|p| !self.state.projects.iter().any(|mine| mine.fire_code.as_deref() == Some(p.id.as_str()) || crate::configs::same_path(&mine.path, &p.path)))
            .filter(|p| Path::new(&p.path).is_dir())
            .map(|p| json!({ "id": p.id, "name": p.name, "path": p.path, "hub": p.hub.is_some() }))
            .collect();
        json!({ "available": offer })
    }

    /// Adds Fire Code's codebases: each uses Fire Code's own settings file (linked, so a change in either app reaches
    /// the other) and its codebase folder (`Project::fire_code`), with Fire Code's vault shared - so its providers,
    /// skills, Python tools and their approvals, instructions and memory work here unchanged. Its chat tabs come too,
    /// by name (`merge_fire_code_chats`); the conversations do not - OpenCode cannot read Light Code's.
    pub(crate) fn import_fire_code(&mut self, ids: &[String], webview: &WebView) {
        let Some(root) = crate::edition::fire_code_root() else {
            send(webview, json!({ "type": "notice", "level": "error", "text": "Fire Code is not set up for this Windows user, so there is nothing to take from it." }));
            return;
        };
        let theirs = crate::state::State::load(&crate::state::Paths { root });
        let mut added = Vec::new();
        for project in theirs.projects.iter().filter(|p| ids.contains(&p.id)) {
            if self.state.projects.iter().any(|mine| mine.fire_code.as_deref() == Some(project.id.as_str()) || crate::configs::same_path(&mine.path, &project.path)) {
                continue;
            }
            if !Path::new(&project.config_file).is_file() {
                // Fire Code has not saved a setting for it yet: create the file it would, so both point at one.
                if let Some(parent) = Path::new(&project.config_file).parent() {
                    let _ = std::fs::create_dir_all(parent);
                }
                let _ = std::fs::write(&project.config_file, "{}\n");
            }
            let id = crate::state::new_id();
            self.state.projects.push(crate::state::Project {
                id: id.clone(),
                name: project.name.clone(),
                path: project.path.clone(),
                config_mode: crate::state::ConfigMode::Link,
                config_file: project.config_file.clone(),
                config_source: Some(format!("Fire Code - {}", project.config_file)),
                keep_awake: false,
                last_used: crate::state::now_millis(),
                accent: project.accent.clone(),
                chats: Vec::new(),
                first_chat_name: None,
                hub: project.hub.clone(),
                archived: Vec::new(),
                last_chat: 0,
                fire_code: Some(project.id.clone()),
            });
            if let Some(mine) = self.state.projects.last_mut() {
                merge_fire_code_chats(mine, project, &[]);
            }
            self.state.settings.fire_code_chats.push(id.clone());
            added.push(id);
        }
        self.state.save(&self.paths);
        self.push_projects(webview);
        let text = match added.len() {
            0 => "Those codebases are already here.".to_string(),
            1 => "Added 1 codebase from Fire Code. It uses Fire Code's settings, skills and tools as they are.".to_string(),
            n => format!("Added {n} codebases from Fire Code. They use Fire Code's settings, skills and tools as they are."),
        };
        send(webview, json!({ "type": "notice", "level": "info", "text": text }));
        if let Some(first) = added.first().cloned() {
            self.select(&first, webview);
        }
    }

    /// Brings Fire Code's chat tabs into codebases taken from it (asked for: "retain the chats too with the same name"):
    /// each Fire Code chat this codebase has no tab of the same name for gets one - its name, and its branch folder
    /// when that folder is still there. The conversation itself is Light Code's history, which OpenCode cannot load, so
    /// each starts a fresh OpenCode conversation. `only`: one codebase, on request; otherwise every codebase taken from
    /// Fire Code that has not had its chats brought over once. Returns how many tabs were added.
    pub(crate) fn take_fire_code_chats(&mut self, only: Option<&str>) -> usize {
        let Some(root) = crate::edition::fire_code_root() else { return 0 };
        let theirs = crate::state::State::load(&crate::state::Paths { root });
        let mut added = 0;
        let ids: Vec<String> = self
            .state
            .projects
            .iter()
            .filter(|p| p.fire_code.is_some())
            .filter(|p| match only {
                Some(id) => p.id == id,
                None => !self.state.settings.fire_code_chats.contains(&p.id),
            })
            .map(|p| p.id.clone())
            .collect();
        for id in ids {
            let on_disk = crate::state::chat_numbers_on_disk(&self.paths.project_dir(&id));
            let Some(mine) = self.state.project_mut(&id) else { continue };
            let Some(source) = mine.fire_code.clone().and_then(|from| theirs.projects.iter().find(|p| p.id == from).cloned()) else { continue };
            added += merge_fire_code_chats(mine, &source, &on_disk);
            if !self.state.settings.fire_code_chats.contains(&id) {
                self.state.settings.fire_code_chats.push(id);
            }
        }
        self.state.save(&self.paths);
        added
    }

    /// Settings > OpenCode: what was chosen, the program that runs, and its version (read off the window's thread -
    /// OpenCode 2's program is large and takes a moment to answer `--version`).
    pub(crate) fn opencode_program_status(&self, webview: &WebView) {
        let chosen = self.state.settings.opencode_program.clone();
        let program = pty::find_opencode();
        send(webview, json!({ "type": "opencodeProgram", "chosen": chosen, "program": program.as_ref().map(|p| p.to_string_lossy()), "version": null, "checking": program.is_some() }));
        let Some(program) = program else { return };
        let proxy = self.proxy.clone();
        std::thread::spawn(move || {
            let version = opencode_version(&program);
            let _ = proxy.send_event(UserEvent::Page(json!({ "type": "opencodeProgram", "chosen": chosen, "program": program.to_string_lossy(), "version": version, "checking": false })));
        });
    }

    /// Use this OpenCode from now on (or none: find it again). Refused unless it names something OpenCode starts from.
    /// Running chats are told, and start OpenCode again on it.
    pub(crate) fn save_opencode_program(&mut self, path: Option<String>, webview: &WebView) {
        let path = path.map(|p| p.trim().trim_matches('"').to_string()).filter(|p| !p.is_empty());
        if let Some(given) = &path {
            if pty::resolve_opencode(Path::new(given)).is_none() {
                send(webview, json!({ "type": "notice", "level": "error", "text": format!("{given} is not OpenCode: choose opencode.exe, npm's opencode.cmd, or the folder that holds either.") }));
                return;
            }
        }
        self.state.settings.opencode_program = path.clone();
        crate::edition::set_opencode_program(path.map(PathBuf::from));
        self.state.save(&self.paths);
        if let Some(program) = pty::find_opencode() {
            for rt in self.runtime.values() {
                if let Some(process) = rt.process.as_ref() {
                    process.send_line(&json!({ "type": "opencode", "op": "program", "path": program.to_string_lossy() }));
                }
            }
        }
        self.opencode_program_status(webview);
    }

    /// OpenCode was quit (or never found): start it again on the layer the running host already wrote.
    /// The tab asks for OpenCode's web page: the host says which conversation to open (opencode_line, `web`).
    pub(crate) fn opencode_web(&mut self, id: &str, webview: &WebView) {
        let Some(rt) = self.runtime.get(id) else { return };
        let ready = rt.opencode_screen.is_some() && rt.opencode_password.is_some() && rt.opencode_port.is_some();
        match rt.process.as_ref() {
            Some(process) if ready => {
                process.send_line(&json!({ "type": "opencode", "op": "web" }));
            }
            _ => {
                // OpenCode 1.x has no web page: the tab says so once and shows the terminal.
                let unsupported = rt.pty.is_some() && rt.opencode_password.is_none();
                let text = if unsupported { "The web page needs OpenCode 2; this tab runs OpenCode 1.x." } else { "OpenCode is not running in this tab yet." };
                send(webview, json!({ "type": "opencodeWeb", "id": id, "error": text, "unsupported": unsupported }));
            }
        }
    }

    pub(crate) fn pty_restart(&mut self, id: &str, webview: &WebView) {
        let Some(rt) = self.runtime.get(id) else { return };
        if rt.pty.is_some() || rt.opencode_pending.is_some() || rt.process.is_none() {
            return;
        }
        if rt.opencode_screen.is_some() {
            // OpenCode 2 with its server still up: only the screen is needed again.
            return self.pty_open(id);
        }
        // The host has the layer and the token; asking it to say so again is the one source of truth for both.
        if let Some(process) = &rt.process {
            process.send_line(&json!({ "type": "opencode", "op": "announce" }));
        }
        let _ = webview;
    }
}

#[cfg(test)]
mod web_tests {
    use super::*;

    #[test]
    fn opencode_is_given_one_spelling_of_a_folder() {
        assert_eq!(opencode_folder("d:\\Developments\\test"), "D:\\Developments\\test");
        assert_eq!(opencode_folder("D:\\x"), "D:\\x");
        assert_eq!(opencode_folder("\\\\server\\share"), "\\\\server\\share");
        assert_eq!(opencode_folder(""), "");
    }

    #[test]
    fn the_web_page_stays_on_the_tabs_own_server() {
        assert!(web_path_ok("/server/aHR0cDovLzEyNy4wLjAuMTo0NzgzMQ/session/ses_d9ca0a"));
        assert!(!web_path_ok("//evil.example/x"));
        assert!(!web_path_ok("http://evil.example/"));
        assert!(!web_path_ok("/x?y=1"));
        assert!(!web_path_ok("/x@y"));
        assert_eq!(web_url(47831, "pw", "/"), "http://127.0.0.1:47831/?auth_token=b3BlbmNvZGU6cHc%3D");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_model_and_session_options_reach_opencode() {
        let args = json!(["-m", "firecode-gw/glm-5", "-s", "ses_abc", "--auto", "x", "-m", "--port", "-s", "ses\nevil"]);
        assert_eq!(safe_args(Some(&args)), vec!["-m", "firecode-gw/glm-5", "-s", "ses_abc"]);
        assert!(safe_args(None).is_empty());
    }

    #[test]
    fn a_ready_line_says_whether_to_replace_a_running_terminal() {
        let first = read_ready(&json!({ "ready": { "env": { "A": "1" } } })).unwrap();
        assert!(!first.restart);
        assert!(first.args.is_empty());
        let again = read_ready(&json!({ "ready": { "env": {}, "restart": true, "args": ["-s", "ses_1"] } })).unwrap();
        assert!(again.restart);
        assert_eq!(again.args, vec!["-s", "ses_1"]);
    }

    #[test]
    fn the_host_says_which_opencode_it_found_and_nothing_else_becomes_an_argument() {
        assert_eq!(read_ready(&json!({ "ready": { "env": {}, "api": 2 } })).unwrap().api, 2);
        assert_eq!(read_ready(&json!({ "ready": { "env": {} } })).unwrap().api, 1);
        // Anything but -m / -s pairs is dropped, so the line cannot add --server or another program's flags.
        let ready = read_ready(&json!({ "ready": { "env": {}, "args": ["--server", "http://evil", "-s", "ses_2", "-m", "--yolo"] } })).unwrap();
        assert_eq!(ready.args, vec!["-s", "ses_2"]);
    }
}

#[cfg(test)]
mod finding {
    use crate::pty::resolve_opencode;

    /// npm's launchers, as installed for OpenCode 2 (`@opencode/cli`) and 1.x (`opencode-ai`). Reported: choosing the
    /// launcher gave Windows error 193 - a .cmd is not a program - and 2.x was not found at all.
    #[test]
    fn a_launcher_or_its_folder_resolves_to_the_program_it_names() {
        for package in ["@opencode\\cli", "opencode-ai"] {
            let folder = std::env::temp_dir().join(format!("foc-find-{}-{}", std::process::id(), package.replace(['@', '\\'], "-")));
            let exe = folder.join("node_modules").join(package).join("bin").join("opencode.exe");
            std::fs::create_dir_all(exe.parent().unwrap()).unwrap();
            std::fs::write(&exe, b"MZ").unwrap();
            std::fs::write(folder.join("opencode.cmd"), format!("@ECHO off\r\nCALL :find_dp0\r\n\"%dp0%\\node_modules\\{package}\\bin\\opencode.exe\"   %*\r\n")).unwrap();
            std::fs::write(folder.join("other.cmd"), "@echo hello\r\n").unwrap();
            assert_eq!(resolve_opencode(&folder.join("opencode.cmd")), Some(exe.clone()));
            assert_eq!(resolve_opencode(&folder), Some(exe.clone()));
            assert_eq!(resolve_opencode(&exe), Some(exe.clone()));
            assert_eq!(resolve_opencode(&folder.join("other.cmd")), None);
            assert_eq!(resolve_opencode(&folder.join("missing.exe")), None);
            let _ = std::fs::remove_dir_all(&folder);
        }
    }
}

/// Adds to `mine` a tab for each of `theirs`' chats it has none of the same name for (open or archived, any case):
/// the name, and the branch folder and branch when the folder is still there. The first chat's name too, when this
/// one has none of its own. Numbered after everything this codebase has used, so no old chat folder is reused.
pub(crate) fn merge_fire_code_chats(mine: &mut crate::state::Project, theirs: &crate::state::Project, on_disk: &[u32]) -> usize {
    if mine.first_chat_name.is_none() {
        mine.first_chat_name = theirs.first_chat_name.clone();
    }
    let mut added = 0;
    for chat in &theirs.chats {
        let name = chat.name.trim();
        let taken = mine.chats.iter().map(|c| c.name.as_str()).chain(mine.archived.iter().map(|c| c.name.as_str())).any(|n| n.trim().eq_ignore_ascii_case(name));
        if name.is_empty() || taken {
            continue;
        }
        let folder = chat.folder.clone().filter(|f| Path::new(f).is_dir());
        let branch = folder.as_ref().and(chat.branch.clone());
        let id = mine.next_chat_id(on_disk);
        mine.last_chat = id;
        mine.chats.push(crate::state::Chat { id, name: name.to_string(), folder, branch });
        added += 1;
    }
    added
}

#[cfg(test)]
mod fire_code_chat_tests {
    use super::merge_fire_code_chats;
    use crate::state::Project;

    fn project(chats: serde_json::Value) -> Project {
        serde_json::from_value(serde_json::json!({ "id": "p", "name": "Payments", "path": "D:/payments", "configMode": "new", "configFile": "c", "chats": chats })).unwrap()
    }

    #[test]
    fn fire_codes_tabs_come_over_by_name_once_with_folders_that_still_exist() {
        let here = std::env::temp_dir();
        let mut theirs = project(serde_json::json!([
            { "id": 2, "name": "Refunds" },
            { "id": 3, "name": "PAY-7 · Login", "folder": here.to_string_lossy(), "branch": "bugfix/PAY-7" },
            { "id": 4, "name": "Gone branch", "folder": "Z:/no/such/folder", "branch": "feature/x" }
        ]));
        theirs.first_chat_name = Some("Main".into());
        let mut mine = project(serde_json::json!([{ "id": 2, "name": "refunds" }]));
        assert_eq!(merge_fire_code_chats(&mut mine, &theirs, &[5]), 2);
        let names: Vec<_> = mine.chats.iter().map(|c| (c.id, c.name.as_str(), c.branch.as_deref())).collect();
        // "refunds" was already here; numbering goes past the folder 5 on disk; a folder that is gone is not kept.
        assert_eq!(names, vec![(2, "refunds", None), (6, "PAY-7 · Login", Some("bugfix/PAY-7")), (7, "Gone branch", None)]);
        assert_eq!(mine.first_chat_name.as_deref(), Some("Main"));
        // Again: nothing new.
        assert_eq!(merge_fire_code_chats(&mut mine, &theirs, &[5]), 0);
    }
}
