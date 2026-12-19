//! Exporting and importing monitoring set-ups as a file (asked for: "export and import this monitoring settings, another
//! user should be able to import and same monitoring should appearing for him, so that team settings can be consistent",
//! then "make selectable on which monitoring setting has to be exported").
//!
//! The file holds what the exporter ticked: the monitoring settings that make sense on another computer (notification
//! modes, quiet hours, history kept, the team index - never the codebase monitoring runs with, extra folders or a
//! stopped scheduler), alert feeds without what is each person's own (their codebase, the agent's provider, whether it
//! runs, its tools), groups kept on this computer, and monitors as their skill files.
//!
//! On import everything is offered with its own tick. A feed or group with the same name replaces the one here (the
//! importer's own parts of a feed are kept); a monitor is written to the personal skills folder only when no monitor of
//! that name exists, and - like every monitor that arrives - runs only once approved here (Review all). Nothing in the
//! file can approve anything.

use super::*;
use crate::alerts::{Feed, FeedsFile, Group};
use serde::{Deserialize, Serialize};

pub const FORMAT: &str = "fire-code-monitoring";
pub const VERSION: u32 = 1;
/// A monitor skill bigger than this is not carried (a monitor block is a few kilobytes).
const MONITOR_TEXT_MAX: usize = 256 * 1024;
/// The monitoring settings that travel. The rest describe this computer.
const SETTINGS_KEYS: [&str; 11] = ["red", "amber", "purple", "blue", "green", "repeatMinutes", "recovery", "quietHours", "quietLetsRedThrough", "retentionDays", "teamIndex"];

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct MonitoringFile {
    pub format: String,
    pub version: u32,
    pub exported_at: i64,
    /// The chosen monitoring settings (`SETTINGS_KEYS` only), and the team history's connection id so an importer with
    /// a connection of that id is pointed at it.
    pub settings: Option<Value>,
    pub feeds: Vec<Feed>,
    pub groups: Vec<Group>,
    pub monitors: Vec<MonitorFile>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct MonitorFile {
    pub name: String,
    pub title: String,
    /// The skill file, as written.
    pub text: String,
}

/// A feed as it travels: the parts each person chooses for themselves are left out, as when a feed is shared.
pub fn feed_for_file(feed: &Feed) -> Feed {
    let mut copy = feed.clone();
    copy.codebase = String::new();
    copy.agent.profile_id = String::new();
    copy.agent.model = String::new();
    copy.agent.enabled = false;
    copy.agent.tools = Vec::new();
    copy.agent.tools_chosen = false;
    // A meanings cache sends alert titles to an embedding endpoint: each person switches it on for themselves.
    copy.meanings = false;
    copy.meanings_store = String::new();
    copy
}

/// A feed from a file over one already here: the file's settings, the importer's own choices kept.
pub fn merge_feed(incoming: &Feed, mine: Option<&Feed>, store_id: Option<&str>) -> Feed {
    let mut next = incoming.clone();
    if let Some(mine) = mine {
        next.codebase = mine.codebase.clone();
        next.agent.profile_id = mine.agent.profile_id.clone();
        next.agent.model = mine.agent.model.clone();
        next.agent.enabled = mine.agent.enabled;
        next.agent.tools = mine.agent.tools.clone();
        next.agent.tools_chosen = mine.agent.tools_chosen;
        next.enabled = mine.enabled;
    }
    if let Some(id) = store_id.filter(|id| !id.is_empty()) {
        next.store_id = id.to_string();
    }
    next
}

/// Only the settings that travel, from the whole settings object.
pub fn settings_for_file(settings: &Value) -> Value {
    let mut out = serde_json::Map::new();
    for key in SETTINGS_KEYS.iter().chain(["teamStore"].iter()) {
        if let Some(v) = settings.get(*key) {
            out.insert((*key).to_string(), v.clone());
        }
    }
    Value::Object(out)
}

/// The file's settings over these, keeping the team connection unless the importer has one of that id.
pub fn apply_settings(current: &Value, incoming: &Value, connections: &[String]) -> Value {
    let mut next = current.clone();
    for key in SETTINGS_KEYS {
        if let Some(v) = incoming.get(key) {
            next[key] = v.clone();
        }
    }
    if let Some(id) = incoming.get("teamStore").and_then(Value::as_str) {
        if connections.iter().any(|c| c == id) {
            next["teamStore"] = json!(id);
        }
    }
    next
}

/// A monitor's name is used as a folder name: letters, digits, - and _ only.
pub fn safe_monitor_name(name: &str) -> bool {
    !name.is_empty() && name.len() <= 100 && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

pub fn parse(text: &str) -> Result<MonitoringFile, String> {
    let file: MonitoringFile = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|e| format!("That is not a monitoring file Fire Code can read ({e})."))?;
    if file.format != FORMAT {
        return Err("That is not a Fire Code monitoring file (export one from Monitoring settings → Export).".into());
    }
    if file.version > VERSION {
        return Err("That file was exported by a newer Fire Code. Update Fire Code to import it.".into());
    }
    Ok(file)
}

impl App {
    /// The file for what was ticked.
    pub(crate) fn monitoring_export(&self, settings: bool, feeds: &[String], groups: &[String], monitors: &[String]) -> MonitoringFile {
        let file = &self.monitoring.feeds.file;
        MonitoringFile {
            format: FORMAT.into(),
            version: VERSION,
            exported_at: monitor::now_secs(),
            settings: settings.then(|| settings_for_file(&serde_json::to_value(&self.monitoring.settings).unwrap_or_default())),
            feeds: file.feeds.iter().filter(|f| feeds.contains(&f.name)).map(feed_for_file).collect(),
            groups: file.groups.iter().filter(|g| !g.shared && groups.contains(&g.id)).cloned().collect(),
            monitors: self
                .monitoring
                .found
                .iter()
                .filter(|f| monitors.contains(&f.name))
                .filter_map(|f| {
                    let text = std::fs::read_to_string(&f.file).ok().filter(|t| t.len() <= MONITOR_TEXT_MAX)?;
                    Some(MonitorFile { name: f.name.clone(), title: f.title(), text })
                })
                .collect(),
        }
    }

    /// What the import dialog shows for a file: each part with whether something of that name is here already.
    pub(crate) fn monitoring_import_preview(&self, file: &MonitoringFile) -> Value {
        let here = &self.monitoring.feeds.file;
        let connections: Vec<String> = self.team_stores().into_iter().map(|(id, _)| id).collect();
        json!({
            "type": "monitoringImport",
            "settings": file.settings.is_some(),
            "feeds": file.feeds.iter().map(|f| json!({
                "name": f.name, "title": f.shown_title(), "exists": here.feeds.iter().any(|m| m.name == f.name),
                "storeId": f.store_id, "storeHere": connections.contains(&f.store_id),
            })).collect::<Vec<_>>(),
            "groups": file.groups.iter().map(|g| json!({ "id": g.id, "name": g.name, "exists": here.groups.iter().any(|m| m.id == g.id) })).collect::<Vec<_>>(),
            "monitors": file.monitors.iter().map(|m| json!({
                "name": m.name, "title": m.title, "exists": self.monitoring.found.iter().any(|f| f.name == m.name), "valid": safe_monitor_name(&m.name),
            })).collect::<Vec<_>>(),
            "teamStores": self.team_stores().into_iter().map(|(id, label)| json!({ "id": id, "label": label })).collect::<Vec<_>>(),
        })
    }

    /// Applies what was ticked from the file chosen last. A sentence saying what changed.
    pub(crate) fn monitoring_import(&mut self, file: &MonitoringFile, settings: bool, feeds: &[String], groups: &[String], monitors: &[String], store_id: Option<&str>) -> Result<String, String> {
        let mut said: Vec<String> = Vec::new();
        if settings {
            if let Some(incoming) = &file.settings {
                let connections: Vec<String> = self.team_stores().into_iter().map(|(id, _)| id).collect();
                let current = serde_json::to_value(&self.monitoring.settings).unwrap_or_default();
                let next: monitor::Settings = serde_json::from_value(apply_settings(&current, incoming, &connections)).map_err(|e| format!("The file's monitoring settings are not valid: {e}"))?;
                self.monitoring.settings = next;
                self.monitoring.store.save_settings(&self.monitoring.settings)?;
                said.push("the monitoring settings".into());
            }
        }
        let connections: Vec<String> = self.team_stores().into_iter().map(|(id, _)| id).collect();
        let mut feed_count = 0;
        let mut group_count = 0;
        {
            let here: &mut FeedsFile = &mut self.monitoring.feeds.file;
            for incoming in file.feeds.iter().filter(|f| feeds.contains(&f.name)) {
                let store = if connections.contains(&incoming.store_id) { None } else { store_id };
                if store.is_none() && !connections.contains(&incoming.store_id) {
                    return Err(format!("The alert feed \"{}\" reads the connection \"{}\", which is not in these settings. Choose the connection the alerts are in.", incoming.shown_title(), incoming.store_id));
                }
                let mine = here.feeds.iter().position(|m| m.name == incoming.name);
                let next = merge_feed(incoming, mine.map(|i| &here.feeds[i]), store);
                if let Some(problem) = next.problem() {
                    return Err(format!("The alert feed \"{}\" in the file is not complete: {problem}", incoming.shown_title()));
                }
                match mine {
                    Some(i) => here.feeds[i] = next,
                    None => here.feeds.push(next),
                }
                feed_count += 1;
            }
            for incoming in file.groups.iter().filter(|g| groups.contains(&g.id) && !g.name.trim().is_empty()) {
                let mut next = incoming.clone();
                next.shared = false;
                match here.groups.iter().position(|m| m.id == incoming.id) {
                    Some(i) => here.groups[i] = next,
                    None => here.groups.push(next),
                }
                group_count += 1;
            }
        }
        if feed_count + group_count > 0 {
            self.monitoring.feeds.store.save_feeds(&self.monitoring.feeds.file)?;
        }
        if feed_count > 0 {
            said.push(format!("{feed_count} alert feed(s)"));
        }
        if group_count > 0 {
            said.push(format!("{group_count} group(s)"));
        }
        let folder = system::personal_skills_dir();
        let mut written = 0;
        let mut skipped: Vec<String> = Vec::new();
        for m in file.monitors.iter().filter(|m| monitors.contains(&m.name)) {
            if !safe_monitor_name(&m.name) || m.text.len() > MONITOR_TEXT_MAX || self.monitoring.found.iter().any(|f| f.name == m.name) {
                skipped.push(m.name.clone());
                continue;
            }
            let dir = folder.join(&m.name);
            std::fs::create_dir_all(&dir).map_err(|e| format!("Could not make {}: {e}", dir.display()))?;
            let target = dir.join("SKILL.md");
            // Never over a file already there: a monitor of that name that failed to load is still somebody's.
            match std::fs::OpenOptions::new().write(true).create_new(true).open(&target) {
                Ok(mut out) => {
                    use std::io::Write;
                    out.write_all(m.text.as_bytes()).map_err(|e| format!("Could not write {}: {e}", target.display()))?;
                    written += 1;
                }
                Err(_) => skipped.push(m.name.clone()),
            }
        }
        if written > 0 {
            said.push(format!("{written} monitor(s) - each runs once you approve it (Review all)"));
        }
        self.monitor_scan();
        let mut text = if said.is_empty() { "Nothing was imported.".to_string() } else { format!("Imported {}.", said.join(", ")) };
        if !skipped.is_empty() {
            text.push_str(&format!(" Not imported, a monitor of that name is here already: {}.", skipped.join(", ")));
        }
        Ok(text)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn feed(name: &str) -> Feed {
        Feed { name: name.into(), title: "Ops".into(), store_id: "os".into(), index: "ops-*".into(), ..Default::default() }
    }

    #[test]
    fn a_feed_travels_without_what_is_each_persons_own_and_keeps_the_importers() {
        let mut mine = feed("ops");
        mine.codebase = "p1".into();
        mine.agent.enabled = true;
        mine.agent.profile_id = "gw".into();
        mine.agent.tools = vec!["autosys_status".into()];
        mine.agent.prompt = "Dismiss backups.".into();
        mine.shared_actions = true;
        let out = feed_for_file(&mine);
        assert_eq!((out.codebase.as_str(), out.agent.enabled, out.agent.profile_id.as_str(), out.agent.tools.len()), ("", false, "", 0));
        assert_eq!(out.agent.prompt, "Dismiss backups.");
        assert!(out.shared_actions);
        let mut theirs = feed("ops");
        theirs.codebase = "p9".into();
        theirs.agent.enabled = true;
        theirs.agent.tools = vec!["jira_get_issue".into()];
        let merged = merge_feed(&out, Some(&theirs), Some("other"));
        assert_eq!(merged.codebase, "p9");
        assert!(merged.agent.enabled);
        assert_eq!(merged.agent.tools, vec!["jira_get_issue".to_string()]);
        assert_eq!(merged.agent.prompt, "Dismiss backups.");
        assert_eq!(merged.store_id, "other");
    }

    #[test]
    fn only_settings_that_make_sense_elsewhere_travel() {
        let settings = json!({ "enabled": true, "executor": "p1", "red": "alarm", "quietHours": "22:00-07:00", "extraFolders": ["C:/x"], "teamStore": "os", "teamIndex": "team-mon", "schedulerStopped": true });
        let out = settings_for_file(&settings);
        assert_eq!(out, json!({ "red": "alarm", "quietHours": "22:00-07:00", "teamStore": "os", "teamIndex": "team-mon" }));
        let current = json!({ "executor": "mine", "red": "toast", "teamStore": "keep", "teamIndex": "old" });
        let applied = apply_settings(&current, &out, &["keep".into()]);
        assert_eq!(applied, json!({ "executor": "mine", "red": "alarm", "quietHours": "22:00-07:00", "teamStore": "keep", "teamIndex": "team-mon" }));
        assert_eq!(apply_settings(&current, &out, &["os".into()])["teamStore"], "os");
    }

    #[test]
    fn a_file_is_read_only_when_it_is_one_and_a_monitor_name_is_a_safe_folder() {
        assert!(parse(r#"{"format":"fire-code-monitoring","version":1,"feeds":[]}"#).is_ok());
        assert!(parse(r#"{"format":"fire-code-setup","version":1}"#).is_err());
        assert!(parse(r#"{"format":"fire-code-monitoring","version":9}"#).is_err());
        assert!(safe_monitor_name("disk-space_1"));
        assert!(!safe_monitor_name("../evil") && !safe_monitor_name("a b") && !safe_monitor_name(""));
    }
}
