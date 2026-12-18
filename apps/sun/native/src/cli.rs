//! `fire-opencode --cli` with the window's setup (Fire Open Code 0.3.17).
//!
//! Until 0.3.16 `--cli` started a host on its own blank folder (`<data>\cli`): none of the window's providers, MCP
//! servers, skills, keys or credentials. Now the npm launcher asks this program first - `fire-opencode.exe --cli-spec
//! <folder>` - and gets back, as one line of JSON, how a chat of the codebase holding that folder is started: its
//! settings file, the shared secrets and credentials, the codebase folder, approvals, other codebases and the
//! environment set in Settings. The launcher then starts the host in the terminal with `--opencode-cli`.
//!
//! The vault key travels in that JSON and on to the host in its environment (`--secrets-key-env`), which removes it
//! before starting anything; a chat's host is given it on stdin instead, but here stdin is OpenCode's terminal. It is
//! printed only into the launcher's pipe, never to a terminal or a file, and only for a folder Fire Open Code knows.
//! Nothing is written: no state, no key - a vault that does not exist yet means no codebase either.

use std::path::Path;

use serde_json::json;

use crate::state::{Paths, State};
use crate::{environment, state, system, vault};

/// The codebase holding `folder`: the deepest codebase folder it is in, compared without regard to case or slashes.
pub fn codebase_for<'a>(state: &'a State, folder: &str) -> Option<&'a state::Project> {
    let norm = |p: &str| p.replace('/', "\\").trim_end_matches('\\').to_lowercase();
    let wanted = norm(folder);
    state
        .projects
        .iter()
        .filter(|p| p.hub.is_none())
        .filter(|p| {
            let base = norm(&p.path);
            !base.is_empty() && (wanted == base || wanted.starts_with(&format!("{base}\\")))
        })
        .max_by_key(|p| p.path.len())
}

/// Prints the launch for `folder` and returns the exit code.
pub fn print_spec(folder: &str) -> i32 {
    let paths = Paths::new();
    let state = State::load(&paths);
    let Some(project) = codebase_for(&state, folder) else {
        println!("{}", json!({ "none": "This folder is not one of Fire Open Code's codebases. Add it in the window to use its settings here." }));
        return 0;
    };
    if !paths.vault_paths().root.join("vault.key").is_file() {
        println!("{}", json!({ "none": "Fire Open Code has not been set up on this computer yet. Open the window once." }));
        return 0;
    }
    let vault = match vault::Vault::open(&paths.vault_paths()) {
        Ok(vault) => vault,
        Err(error) => {
            println!("{}", json!({ "none": format!("Fire Open Code's saved keys could not be opened: {error}") }));
            return 0;
        }
    };
    let environment = environment::resolve(&state.settings.path_prefix, &state.settings.env, &vault, &[]);
    let names = state::mention_names(&state.projects);
    let mention_name = names.iter().find(|(pid, _)| *pid == project.id).map(|(_, n)| n.clone()).unwrap_or_default();
    let mut args: Vec<String> = vec![
        "--workspace".into(),
        project.path.clone(),
        "--data-dir".into(),
        paths.project_dir(&project.id).join("cli").to_string_lossy().into_owned(),
        "--config-file".into(),
        state.config_file(&project.id),
        "--secrets-file".into(),
        paths.vault_paths().secrets_file().to_string_lossy().into_owned(),
        "--secrets-key-env".into(),
        "--credentials-file".into(),
        vault.credentials_file().to_string_lossy().into_owned(),
        "--shared-workspace".into(),
        "--mirror-dir".into(),
        paths.mirrors().to_string_lossy().into_owned(),
        "--codebase-dir".into(),
        state.codebase_dir(&paths, &project.id).to_string_lossy().into_owned(),
        "--approved-tools".into(),
        system::shared_approvals_file().to_string_lossy().into_owned(),
        "--mention-name".into(),
        mention_name,
        "--change-ledger".into(),
        paths.project_dir(&project.id).join("changes.jsonl").to_string_lossy().into_owned(),
        "--chat-label".into(),
        "Terminal".into(),
        "--no-schedules".into(),
    ];
    if state.settings.reach_anywhere {
        args.push("--reach-anywhere".into());
    }
    for (p, (_, name)) in state.projects.iter().zip(names.iter()) {
        if p.id != project.id && Path::new(&p.path).is_dir() {
            args.push("--sibling".into());
            args.push(format!("{name}={}", p.path));
        }
    }
    let env: serde_json::Map<String, serde_json::Value> = environment.vars.into_iter().map(|(k, v)| (k, serde_json::Value::String(v))).collect();
    println!(
        "{}",
        json!({
            "codebase": project.name,
            "folder": project.path,
            "args": args,
            "env": env,
            "path": environment.path,
            "secretsKey": vault.key_hex(),
            "problems": environment.problems,
        })
    );
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project(id: &str, path: &str) -> state::Project {
        serde_json::from_value(json!({ "id": id, "name": id, "path": path, "configMode": "new", "configFile": "" })).unwrap()
    }

    #[test]
    fn the_deepest_codebase_holding_the_folder_is_chosen() {
        let state = State { projects: vec![project("outer", r"D:\work"), project("inner", r"d:\work\api"), project("other", r"D:\workshop")], ..State::default() };
        assert_eq!(codebase_for(&state, r"D:\work\api\src").map(|p| p.id.as_str()), Some("inner"));
        assert_eq!(codebase_for(&state, "d:/work/README").map(|p| p.id.as_str()), Some("outer"));
        assert_eq!(codebase_for(&state, r"D:\work\").map(|p| p.id.as_str()), Some("outer"));
        // A folder that only starts with a codebase's name is not inside it.
        assert_eq!(codebase_for(&state, r"D:\workshop2").map(|p| p.id.as_str()), None);
        assert!(codebase_for(&state, r"C:\elsewhere").is_none());
    }
}
