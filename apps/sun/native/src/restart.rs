//! Restarting an agent that stopped unexpectedly, when Settings asks for it (`restartStoppedAgents`, on by default).
//!
//! Asked for: "a setting for automatic restart of agents in fire code or fire open code". Only an unexpected stop
//! counts: a chat you put to sleep, closed or stopped, and one that could not be started at all (its folder is gone,
//! Node is missing), wait for you. Never for ever: three times in ten minutes, each after a longer pause, then it waits
//! for Restart - an agent that dies as it starts would otherwise be started again and again out of sight.

use std::time::{Duration, Instant};

use serde_json::json;
use wry::WebView;

use crate::{edition, opencode_app, send, system, App, Phase, UserEvent};

/// The pause before the first, second and third restart. As many entries as restarts allowed in `WITHIN`.
const PAUSES: [Duration; 3] = [Duration::from_secs(3), Duration::from_secs(15), Duration::from_secs(60)];
const WITHIN: Duration = Duration::from_secs(10 * 60);

/// One chat's automatic restarts.
#[derive(Default)]
pub struct AutoRestart {
    /// When the next one is due, while one is planned.
    due: Option<Instant>,
    /// When the recent ones were planned.
    recent: Vec<Instant>,
}

impl AutoRestart {
    /// Plans the next restart: the pause before it and which one it is, or nothing when there were too many already.
    pub fn plan(&mut self, now: Instant) -> Option<(Duration, usize)> {
        self.recent.retain(|at| now.duration_since(*at) < WITHIN);
        let pause = *PAUSES.get(self.recent.len())?;
        self.recent.push(now);
        self.due = Some(now + pause);
        Some((pause, self.recent.len()))
    }

    /// Whether the planned restart is due. Says so once.
    pub fn take_due(&mut self, now: Instant) -> bool {
        let due = self.due.is_some_and(|at| at <= now);
        if due {
            self.due = None;
        }
        due
    }

    /// Nothing is planned any more: it was started, stopped, or the setting was switched off.
    pub fn cancel(&mut self) {
        self.due = None;
    }

    /// Somebody restarted it themselves: the count begins again.
    pub fn forget(&mut self) {
        *self = AutoRestart::default();
    }
}

/// What the tab and the notification say happens next.
pub fn next_words(planned: Option<(Duration, usize)>, on: bool, app: &str, carries_on: bool) -> String {
    let after = if carries_on { "it carries on with the turn it was in" } else { "its conversation is reopened; ask it to carry on" };
    match planned {
        Some((pause, nth)) => format!("{app} restarts it by itself in {} seconds ({nth} of {}), and {after}.", pause.as_secs(), PAUSES.len()),
        None if on => format!("It was restarted {} times in ten minutes, so {app} has stopped trying. Restart it and {after}.", PAUSES.len()),
        None => format!("Restart it and {after}."),
    }
}

impl App {
    /// The restarts that are due, and OpenCode where its own process has gone. On the 3-second timer.
    pub(crate) fn restart_tick(&mut self, webview: &WebView) {
        if !self.state.settings.auto_restart {
            for rt in self.runtime.values_mut() {
                rt.restarts.cancel();
            }
            return;
        }
        let now = Instant::now();
        let mut chats = Vec::new();
        let mut opencodes = Vec::new();
        for (id, rt) in self.runtime.iter_mut() {
            if rt.phase == Phase::Failed && rt.process.is_none() {
                if rt.restarts.take_due(now) {
                    chats.push(id.clone());
                }
            } else if rt.process.is_some() {
                if opencode_app::server_gone(rt) {
                    rt.pty = None;
                    rt.pty_serial += 1;
                    opencode_app::stop_server(rt);
                    rt.opencode_port = None;
                    if rt.restarts.plan(now).is_none() {
                        opencodes.push((id.clone(), false));
                    }
                }
                if rt.restarts.take_due(now) {
                    opencodes.push((id.clone(), true));
                }
            }
        }
        for id in chats {
            if self.state.has_chat(&id) {
                self.start(&id, webview);
            }
        }
        for (id, again) in opencodes {
            if again {
                self.pty_restart(&id, webview);
            } else {
                let title = self.state.chat_title(&id).unwrap_or_default();
                send(webview, json!({ "type": "ptyExited", "id": id, "code": 1, "gone": true }));
                send(webview, json!({ "type": "notice", "level": "error", "text": format!("{title}: OpenCode stopped again after {} restarts in ten minutes. Start it from its tab.", PAUSES.len()) }));
            }
        }
    }

    /// OpenCode ended with an error while the chat's host is up: start it again after a pause. A plain exit is yours.
    pub(crate) fn opencode_ended(&mut self, id: &str, code: u32) {
        if code == 0 || !self.state.settings.auto_restart {
            return;
        }
        // Not one that Fire Code ended itself, by stopping or restarting the chat.
        if let Some(rt) = self.runtime.get_mut(id).filter(|rt| rt.phase == Phase::Running && rt.process.is_some()) {
            let _ = rt.restarts.plan(Instant::now());
        }
    }

    /// The Windows notification for a chat whose agent stopped.
    pub(crate) fn notify_stopped(&self, id: &str, next: &str) {
        if !self.state.settings.notifications {
            return;
        }
        let Some(title) = self.state.chat_title(id) else { return };
        let (proxy, chat) = (self.proxy.clone(), id.to_string());
        system::notify(&title, "The agent stopped unexpectedly.", Some(next), &self.icon_file, &[], move |action| {
            let _ = proxy.send_event(UserEvent::Toast { id: chat.clone(), action });
        });
    }

    /// Plans a restart if the setting is on, and says what happens next.
    pub(crate) fn plan_restart(&mut self, id: &str) -> String {
        let on = self.state.settings.auto_restart;
        let planned = if on { self.runtime.get_mut(id).and_then(|rt| rt.restarts.plan(Instant::now())) } else { None };
        next_words(planned, on, edition::name(), !edition::open_code())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_gives_up_after_three_in_ten_minutes_and_starts_counting_again_later() {
        let mut chat = AutoRestart::default();
        let t = Instant::now();
        assert_eq!(chat.plan(t), Some((PAUSES[0], 1)));
        assert!(!chat.take_due(t));
        assert!(chat.take_due(t + PAUSES[0]));
        assert!(!chat.take_due(t + PAUSES[0]), "due once");
        assert_eq!(chat.plan(t + Duration::from_secs(20)), Some((PAUSES[1], 2)));
        assert_eq!(chat.plan(t + Duration::from_secs(60)), Some((PAUSES[2], 3)));
        chat.cancel();
        assert_eq!(chat.plan(t + Duration::from_secs(120)), None);
        assert!(!chat.take_due(t + WITHIN), "nothing is planned once it gave up");
        // An agent that stops once an hour is restarted every time.
        assert_eq!(chat.plan(t + WITHIN * 2), Some((PAUSES[0], 1)));
    }

    #[test]
    fn restarting_it_yourself_starts_the_count_again() {
        let mut chat = AutoRestart::default();
        let t = Instant::now();
        while chat.plan(t).is_some() {}
        chat.forget();
        assert_eq!(chat.plan(t), Some((PAUSES[0], 1)));
    }

    #[test]
    fn it_says_what_happens_next() {
        assert!(next_words(None, false, "Fire Code", true).starts_with("Restart it"));
        assert!(next_words(Some((PAUSES[0], 1)), true, "Fire Code", true).contains("by itself in 3 seconds (1 of 3)"));
        assert!(next_words(None, true, "Fire Open Code", false).contains("stopped trying"));
        assert!(!next_words(None, true, "Fire Open Code", false).contains("carries on with the turn"));
    }
}
