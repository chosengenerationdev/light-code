//! One chat kept ready (asked for: "so that user can get opencode chat sooner than waiting for loading", then "can we do
//! the same for fire code too, i.e) reusing the loaded session").
//!
//! A new chat is a host (and, in Fire Open Code, an OpenCode server) of its own, which takes seconds to start. One more is started
//! ahead of time for the codebase on screen, under the number its next chat will have, and not shown; + opens it at
//! once and another is started in its place. One OpenCode server is not shared between chats instead: it belongs to the
//! chat that started it - its tools, approvals and settings - and would end under the others when that chat closes.
//!
//! It is nobody's chat until claimed: not in the saved state, not in the sidebar's counts, and it opens no
//! conversation. In Fire Code its page is loaded too, hidden, so + only shows it. Its folder carries a marker, so one left by a closed window is deleted rather than taking a number.

use std::path::Path;
use std::time::{Duration, Instant};
use wry::WebView;

use crate::{edition, state, App, Phase};

/// Marks a chat folder no chat was made of yet.
const MARKER: &str = "ready-chat";
/// The chat on screen has been up this long before another is started beside it.
const SETTLED: Duration = Duration::from_secs(5);
/// Kept while another codebase is looked at for a moment; dropped for that codebase's own after this.
const AWAY: Duration = Duration::from_secs(120);
/// After one stopped by itself.
const RETRY: Duration = Duration::from_secs(30 * 60);
/// Not worth the memory below this much free.
const MIN_FREE: u64 = 3 * 1024 * 1024 * 1024;

#[derive(Default)]
pub(crate) struct Spare {
    key: Option<String>,
    /// What it was started with; started again when that changes (a setting, a codebase added).
    started_with: String,
    /// Since when the codebase on screen is another one.
    away_since: Option<Instant>,
    /// Since when the chat on screen is up with nothing else starting.
    settled_since: Option<Instant>,
    not_before: Option<Instant>,
}

impl Spare {
    pub(crate) fn is(&self, key: &str) -> bool {
        self.key.as_deref() == Some(key)
    }
}

fn free_memory() -> u64 {
    use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    let mut status: MEMORYSTATUSEX = unsafe { std::mem::zeroed() };
    status.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
    if unsafe { GlobalMemoryStatusEx(&mut status) } == 0 {
        return 0;
    }
    status.ullAvailPhys
}

/// Deletes the folders of chats kept ready by an earlier run and never opened.
fn clear_left(project_dir: &Path, known: &[u32]) {
    for number in state::chat_numbers_on_disk(project_dir) {
        let dir = project_dir.join("chats").join(number.to_string());
        if !known.contains(&number) && dir.join(MARKER).is_file() {
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}

impl App {
    /// What a host of this codebase is started with, in one string: a spare started with something else is stale.
    fn spare_inputs(&self, project: &str) -> Option<String> {
        let p = self.state.project(project)?;
        let s = &self.state.settings;
        let others: Vec<(&str, &str)> = self.state.projects.iter().map(|p| (p.name.as_str(), p.path.as_str())).collect();
        Some(format!(
            "{:?}",
            (&p.path, self.state.config_file(project), s.reach_anywhere, &s.path_prefix, serde_json::to_string(&s.env).unwrap_or_default(), &s.startup_script, &s.opencode_program, others)
        ))
    }

    /// Every tick: start one when the chat on screen has settled, drop one that no longer fits.
    pub(crate) fn keep_spare(&mut self, webview: &WebView) {
        let on_screen = self.active.clone();
        let project = on_screen.as_deref().map(|k| state::project_of(k).to_string());
        if let Some(key) = self.spare.key.clone() {
            let mine = state::project_of(&key).to_string();
            let same = project.as_deref() == Some(mine.as_str());
            self.spare.away_since = if same { None } else { Some(self.spare.away_since.unwrap_or_else(Instant::now)) };
            let awake = self.runtime.iter().any(|(k, rt)| *k != key && state::project_of(k) == mine && rt.process.is_some());
            let away = self.spare.away_since.is_some_and(|since| since.elapsed() > AWAY);
            if !self.state.settings.keep_chat_ready || !awake || away || self.spare_inputs(&mine).as_deref() != Some(self.spare.started_with.as_str()) {
                self.drop_spare(false, webview);
            }
            return;
        }
        let (Some(key), Some(project)) = (on_screen, project) else { return };
        // Nothing else may be starting: two OpenCode servers coming up together have failed on its database.
        let busy = self.runtime.values().any(|rt| rt.phase == Phase::Starting || rt.opencode_pending.is_some());
        let up = !busy && self.runtime.get(&key).is_some_and(|rt| rt.phase == Phase::Running && rt.url.is_some() && (rt.opencode_screen.is_some() || !edition::open_code()) && rt.agent != "busy");
        if !up {
            self.spare.settled_since = None;
            return;
        }
        let since = *self.spare.settled_since.get_or_insert_with(Instant::now);
        if !self.state.settings.keep_chat_ready
            || since.elapsed() < SETTLED
            || self.spare.not_before.is_some_and(|at| at > Instant::now())
            || self.state.project(&project).is_none_or(|p| p.hub.is_some())
            || free_memory() < MIN_FREE
        {
            return;
        }
        let Some(inputs) = self.spare_inputs(&project) else { return };
        let dir = self.paths.project_dir(&project);
        let Some(p) = self.state.project(&project) else { return };
        let known: Vec<u32> = p.chats.iter().map(|c| c.id).chain(p.archived.iter().map(|c| c.id)).collect();
        clear_left(&dir, &known);
        let next = format!("{project}~{}", p.next_chat_id(&state::chat_numbers_on_disk(&dir)));
        let folder = self.paths.project_dir(&next);
        if std::fs::create_dir_all(&folder).and_then(|()| std::fs::write(folder.join(MARKER), "")).is_err() {
            return;
        }
        self.spare = Spare { key: Some(next.clone()), started_with: inputs, ..Spare::default() };
        self.announce_spare(webview);
        self.start(&next, webview);
    }

    /// Fire Code: the window loads the ready chat's page out of sight. Not in Fire Open Code, where its page would open a
    /// conversation in the person's OpenCode that nobody asked for.
    pub(crate) fn announce_spare(&self, webview: &WebView) {
        if !edition::open_code() {
            crate::send(webview, serde_json::json!({ "type": "spare", "id": self.spare.key }));
        }
    }

    /// + on this codebase: the number of the chat kept ready for it, which is a chat from here on.
    pub(crate) fn claim_spare(&mut self, project: &str) -> Option<u32> {
        let key = self.spare.key.clone()?;
        let project = state::project_of(project);
        if state::project_of(&key) != project {
            return None;
        }
        let fits = self.spare_inputs(project).as_deref() == Some(self.spare.started_with.as_str());
        let alive = self.runtime.get(&key).is_some_and(|rt| rt.process.is_some());
        if !fits || !alive {
            return None;
        }
        let _ = std::fs::remove_file(self.paths.project_dir(&key).join(MARKER));
        self.spare = Spare::default();
        state::chat_of(&key)?.parse().ok()
    }

    /// Stops the chat kept ready and deletes its folder. `failed`: it stopped by itself, so not again at once.
    pub(crate) fn drop_spare(&mut self, failed: bool, webview: &WebView) {
        let Some(key) = self.spare.key.clone() else { return };
        self.stop(&key, Phase::Stopped);
        self.runtime.remove(&key);
        self.delete_chat_folder(&key, webview);
        self.spare = Spare { not_before: failed.then(|| Instant::now() + RETRY), ..Spare::default() };
        crate::send(webview, serde_json::json!({ "type": "unload", "id": key }));
        self.announce_spare(webview);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_folders_no_chat_was_made_of_are_cleared() {
        let dir = std::env::temp_dir().join(format!("fire-spare-{}", state::now_millis()));
        for n in ["2", "3", "4"] {
            std::fs::create_dir_all(dir.join("chats").join(n)).unwrap();
        }
        std::fs::write(dir.join("chats/3").join(MARKER), "").unwrap();
        std::fs::write(dir.join("chats/4").join(MARKER), "").unwrap();
        // 2 is an ordinary chat's; 4 is marked but known to the state (claimed as the window closed).
        clear_left(&dir, &[4]);
        let mut left = state::chat_numbers_on_disk(&dir);
        left.sort();
        assert_eq!(left, vec![2, 4]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_spare_is_itself_and_nothing_else() {
        let spare = Spare { key: Some("a~3".into()), ..Spare::default() };
        assert!(spare.is("a~3"));
        assert!(!spare.is("a"));
        assert!(!Spare::default().is("a~3"));
    }
}
