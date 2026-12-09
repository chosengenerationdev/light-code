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

/// What the host said when the layer was ready.
struct Ready {
    opencode: Option<PathBuf>,
    env: Vec<(String, String)>,
    /// Extra arguments for OpenCode: the model (`-m provider/model`) and the session to carry on (`-s id`).
    args: Vec<String>,
    /// Replace a terminal already running (the environment or the model changed); otherwise one already running stays.
    restart: bool,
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
    Some(Ready { opencode, env, args, restart })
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
                    "A Light Code tool is waiting for your approval.",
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
        if let Some(reason) = payload.get("failed").and_then(Value::as_str) {
            let text = format!("Light Code's tools could not be prepared for OpenCode: {reason}");
            send(webview, terminal_message(id, format!("\r\n\x1b[31m{text}\x1b[0m\r\n").as_bytes()));
            return;
        }
        let Some(ready) = read_ready(&payload) else { return };
        // Said by the host in words (which provider or server, and where to enter the key); shown once per start.
        if let Some(text) = payload.pointer("/ready/missingText").and_then(Value::as_str).filter(|t| !t.is_empty()) {
            if !ready.restart {
                send(webview, json!({ "type": "notice", "level": "error", "text": text }));
            }
        }
        if let Some(rt) = self.runtime.get_mut(id) {
            if rt.pty.is_some() {
                if !ready.restart {
                    return;
                }
                // Ending it is enough: its exit arrives under an older serial and is ignored.
                rt.pty = None;
                rt.opencode_port = None;
            }
        }
        self.start_terminal(id, ready, webview);
    }

    fn start_terminal(&mut self, id: &str, ready: Ready, webview: &WebView) {
        let workspace = match self.state.chat_folder(id).or_else(|| self.state.project(id).map(|p| p.path.clone())) {
            Some(folder) => folder,
            None => return,
        };
        let Some(rt) = self.runtime.get_mut(id) else { return };
        let Some(program) = ready.opencode.or_else(pty::find_opencode) else {
            let text = "OpenCode was not found on PATH. Install it as you normally would (for example npm i -g opencode-ai), \
                        or set FIRE_OPEN_CODE_OPENCODE to its executable, then press Restart. Fire Open Code uses the OpenCode \
                        you have; it does not bring one.";
            send(webview, terminal_message(id, format!("\r\n\x1b[33m{text}\x1b[0m\r\n").as_bytes()));
            return;
        };
        let port = free_port();
        rt.opencode_port = port;
        let mut args: Vec<String> = port.map(|p| vec!["--port".to_string(), p.to_string()]).unwrap_or_default();
        args.extend(ready.args);
        let job = rt.process.as_ref().map(|p| p.job());
        rt.pty_serial += 1;
        let generation = rt.pty_serial;
        let (cols, rows) = rt.pty_size;
        let (out_proxy, exit_proxy, out_id, exit_id) = (self.proxy.clone(), self.proxy.clone(), id.to_string(), id.to_string());
        let started = pty::Pty::spawn(
            &program,
            &args,
            Path::new(&workspace),
            &ready.env,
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
                // The host talks to OpenCode's own server from here on: config reloads, the plan panel, handoff.
                if let (Some(port), Some(process)) = (port, rt.process.as_ref()) {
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
        rt.opencode_port = None;
        send(webview, json!({ "type": "ptyExited", "id": id, "code": code }));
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
    /// skills, Python tools and their approvals, instructions and memory work here unchanged. Chats are not copied:
    /// each app keeps its own conversations.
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

    /// OpenCode was quit (or never found): start it again on the layer the running host already wrote.
    pub(crate) fn pty_restart(&mut self, id: &str, webview: &WebView) {
        let Some(rt) = self.runtime.get(id) else { return };
        if rt.pty.is_some() || rt.process.is_none() {
            return;
        }
        // The host has the layer and the token; asking it to say so again is the one source of truth for both.
        if let Some(process) = &rt.process {
            process.send_line(&json!({ "type": "opencode", "op": "announce" }));
        }
        let _ = webview;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_model_and_session_options_reach_opencode() {
        let args = json!(["-m", "lightcode-gw/glm-5", "-s", "ses_abc", "--auto", "x", "-m", "--port", "-s", "ses\nevil"]);
        assert_eq!(safe_args(Some(&args)), vec!["-m", "lightcode-gw/glm-5", "-s", "ses_abc"]);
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
}