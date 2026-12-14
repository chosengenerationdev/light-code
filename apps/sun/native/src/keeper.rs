//! The window's MCP server keeper (Fire Code 0.142.0, Fire Open Code 0.3.17; core `mcp/broker.ts`).
//!
//! Each chat's host used to start its own copy of every MCP server. The keeper is one small Node program for the whole
//! window (`host/relay.cjs --mcp-keeper <pipe>`, ~45 MB) that starts each server once and shares it with every chat and
//! codebase starting it the same way. Started the first time a chat starts, not at launch; in a job of its own, so it
//! and every server it started end with the window, and outside any chat's job, so a chat going to sleep does not take
//! the servers other chats are using. Hosts are given the pipe and a token in their environment
//! (`LIGHT_CODE_MCP_BROKER`, `LIGHT_CODE_MCP_BROKER_TOKEN`); the token never appears on a command line.
//!
//! If the keeper cannot start (no relay.cjs, Node refused), hosts are given nothing and start their own servers, as
//! before. A keeper that exits is started again for the next chat; hosts already connected see their servers stopped and
//! can restart them.

use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};

use crate::host;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub struct Keeper {
    child: std::process::Child,
    _job: Option<host::Job>,
    pipe: String,
    token: String,
}

/// The keeper's program: `relay.cjs` beside the host bundle.
fn relay_script() -> Option<PathBuf> {
    let host = crate::system::host_script();
    let relay = host.parent()?.join("relay.cjs");
    relay.is_file().then_some(relay)
}

impl Keeper {
    /// The pipe and token of the running keeper, starting one if there is none. `None` when it cannot start.
    pub fn ensure(slot: &mut Option<Keeper>, log_dir: &Path) -> Option<(String, String)> {
        if let Some(keeper) = slot.as_mut() {
            if matches!(keeper.child.try_wait(), Ok(None)) {
                return Some((keeper.pipe.clone(), keeper.token.clone()));
            }
            *slot = None;
        }
        let script = relay_script()?;
        let token = crate::opencode_app::new_token();
        let pipe = format!(r"\\.\pipe\{}-mcp-{}", crate::edition::folder(), &crate::opencode_app::new_token()[..16]);
        let log = std::fs::File::create(log_dir.join("mcp-keeper.log")).ok()?;
        let err = log.try_clone().ok()?;
        let child = std::process::Command::new(host::resolve_node(&crate::system::node_executable()))
            .arg(script)
            .arg("--mcp-keeper")
            .arg(&pipe)
            .env("LIGHT_CODE_MCP_BROKER_TOKEN", &token)
            .stdin(std::process::Stdio::null())
            .stdout(log)
            .stderr(err)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .ok()?;
        let job = host::Job::for_child(&child);
        // The pipe exists once Node has started listening; a host connecting a moment early retries (its connect waits).
        if !wait_for_pipe(&pipe, std::time::Duration::from_secs(10)) {
            let mut child = child;
            let _ = child.kill();
            return None;
        }
        *slot = Some(Keeper { child, _job: job, pipe: pipe.clone(), token: token.clone() });
        Some((pipe, token))
    }
}

/// Whether the named pipe appears within `limit` (checked by opening it for nothing: the keeper refuses a connection
/// that does not say hello, which costs nothing).
fn wait_for_pipe(pipe: &str, limit: std::time::Duration) -> bool {
    let until = std::time::Instant::now() + limit;
    while std::time::Instant::now() < until {
        if Path::new(pipe).exists() {
            return true;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    false
}
