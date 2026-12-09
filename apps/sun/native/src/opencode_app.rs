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
}

fn read_ready(payload: &Value) -> Option<Ready> {
    let ready = payload.get("ready")?;
    let opencode = ready.get("opencode").and_then(Value::as_str).map(PathBuf::from).filter(|p| p.is_file());
    let env = ready
        .get("env")
        .and_then(Value::as_object)
        .map(|vars| vars.iter().filter_map(|(k, v)| v.as_str().map(|v| (k.clone(), v.to_string()))).collect())
        .unwrap_or_default();
    Some(Ready { opencode, env })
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
        if let Some(missing) = payload.pointer("/ready/missingSecrets").and_then(Value::as_array).filter(|m| !m.is_empty()) {
            let names: Vec<&str> = missing.iter().filter_map(Value::as_str).collect();
            let text = format!("No value is stored for {}; the MCP server(s) using them may not start.", names.join(", "));
            send(webview, json!({ "type": "notice", "level": "error", "text": text }));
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
        let args: Vec<String> = port.map(|p| vec!["--port".to_string(), p.to_string()]).unwrap_or_default();
        let job = rt.process.as_ref().map(|p| p.job());
        let generation = rt.generation;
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
                send(webview, json!({ "type": "ptyStarted", "id": id }));
            }
            Err(error) => {
                send(webview, terminal_message(id, format!("\r\n\x1b[31mOpenCode could not be started: {error}\x1b[0m\r\n").as_bytes()));
            }
        }
    }

    pub(crate) fn pty_output(&mut self, id: &str, generation: u64, data: &[u8], webview: &WebView) {
        let Some(rt) = self.runtime.get_mut(id) else { return };
        if rt.generation != generation {
            return;
        }
        rt.last_activity = std::time::Instant::now();
        send(webview, terminal_message(id, data));
    }

    pub(crate) fn pty_exited(&mut self, id: &str, generation: u64, code: u32, webview: &WebView) {
        let Some(rt) = self.runtime.get_mut(id) else { return };
        if rt.generation != generation {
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
