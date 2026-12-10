//! Which editor a codebase is opened in, for the codebase's and the chat tab's right-click menus.
//!
//! Asked for: "detect if related ide is vs code, or intellij or pycharm, then show accordingly in right click option
//! to open the code base from that editor, same on chat name right click too, if none of the ide detected, show both".
//!
//! Detection reads the folder only: `.vscode` or a `*.code-workspace` file means VS Code; `.idea` means a JetBrains IDE,
//! and its module files say which - a Python module or SDK is PyCharm, a Java one IntelliJ IDEA. When nothing in the
//! folder says, VS Code and every JetBrains IDE installed here are offered. IDEs are found where their installers and
//! JetBrains Toolbox put them, then on PATH; looked for once, the first time a menu is built.

use serde_json::{json, Value};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Editor {
    VsCode,
    IntelliJ,
    PyCharm,
}

impl Editor {
    pub fn id(self) -> &'static str {
        match self {
            Editor::VsCode => "vscode",
            Editor::IntelliJ => "intellij",
            Editor::PyCharm => "pycharm",
        }
    }
    pub fn name(self) -> &'static str {
        match self {
            Editor::VsCode => "VS Code",
            Editor::IntelliJ => "IntelliJ IDEA",
            Editor::PyCharm => "PyCharm",
        }
    }
    pub fn from_id(id: &str) -> Option<Editor> {
        match id {
            "vscode" => Some(Editor::VsCode),
            "intellij" => Some(Editor::IntelliJ),
            "pycharm" => Some(Editor::PyCharm),
            _ => None,
        }
    }
}

/// What the folder itself says. `Jetbrains(None)` is a `.idea` folder that does not say which IDE.
#[derive(Debug, PartialEq, Eq)]
pub struct Detected {
    pub vscode: bool,
    pub jetbrains: Option<Option<Editor>>,
}

pub fn detect(folder: &Path) -> Detected {
    let vscode = folder.join(".vscode").is_dir()
        || std::fs::read_dir(folder)
            .map(|entries| entries.flatten().take(500).any(|e| e.file_name().to_string_lossy().to_lowercase().ends_with(".code-workspace")))
            .unwrap_or(false);
    let idea = folder.join(".idea");
    let jetbrains = idea.is_dir().then(|| jetbrains_kind(&idea));
    Detected { vscode, jetbrains }
}

/// PyCharm or IntelliJ IDEA, from the module files and the project SDK; None when they do not say.
fn jetbrains_kind(idea: &Path) -> Option<Editor> {
    let mut text = String::new();
    if let Ok(entries) = std::fs::read_dir(idea) {
        for entry in entries.flatten().take(50) {
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if name.ends_with(".iml") || name == "misc.xml" {
                if let Ok(content) = std::fs::read_to_string(entry.path()) {
                    text.push_str(&content.chars().take(20_000).collect::<String>());
                }
            }
        }
    }
    if text.contains("PYTHON_MODULE") || text.contains("Python SDK") || text.contains("project-jdk-type=\"Python") {
        Some(Editor::PyCharm)
    } else if text.contains("JAVA_MODULE") || text.contains("JavaSDK") {
        Some(Editor::IntelliJ)
    } else {
        None
    }
}

/// How to start each IDE found on this machine.
#[derive(Clone, Debug)]
enum Launcher {
    /// A program, started directly with the folder as its argument.
    Exe(PathBuf),
    /// A `.cmd` shim or a command on PATH (VS Code's `code`, Toolbox's `pycharm.cmd`), run through cmd.
    Shell(String),
}

fn installed() -> &'static Vec<(Editor, Launcher)> {
    static FOUND: OnceLock<Vec<(Editor, Launcher)>> = OnceLock::new();
    FOUND.get_or_init(|| {
        let mut found = vec![(Editor::VsCode, Launcher::Shell("code".into()))];
        for editor in [Editor::IntelliJ, Editor::PyCharm] {
            if let Some(launcher) = find_jetbrains(editor) {
                found.push((editor, launcher));
            }
        }
        found
    })
}

fn find_jetbrains(editor: Editor) -> Option<Launcher> {
    let (folder_word, exe, script) = match editor {
        Editor::IntelliJ => ("intellij", "idea64.exe", "idea"),
        Editor::PyCharm => ("pycharm", "pycharm64.exe", "pycharm"),
        Editor::VsCode => return None,
    };
    let local = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);
    let mut roots: Vec<PathBuf> = Vec::new();
    if let Some(local) = &local {
        roots.push(local.join("Programs"));
        roots.push(local.join("JetBrains").join("Toolbox").join("apps"));
    }
    for var in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Some(p) = std::env::var_os(var) {
            roots.push(PathBuf::from(p).join("JetBrains"));
        }
    }
    // The newest install wins: sorted by name, which carries the version (PyCharm 2024.3, PyCharm 2025.1).
    let mut hits: Vec<PathBuf> = Vec::new();
    for root in &roots {
        search(root, folder_word, exe, 0, &mut hits);
    }
    hits.sort();
    if let Some(best) = hits.pop() {
        return Some(Launcher::Exe(best));
    }
    // Toolbox's own launch scripts, then PATH.
    if let Some(local) = &local {
        let scripts = local.join("JetBrains").join("Toolbox").join("scripts");
        for name in [format!("{script}.cmd"), format!("{script}64.cmd")] {
            if scripts.join(&name).is_file() {
                return Some(Launcher::Exe(scripts.join(name)));
            }
        }
    }
    let path = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path) {
        for name in [exe.to_string(), format!("{script}.cmd"), format!("{script}.bat")] {
            if dir.join(&name).is_file() {
                return Some(Launcher::Exe(dir.join(name)));
            }
        }
    }
    None
}

/// `<root>/.../bin/<exe>`, only into folders whose name mentions the IDE, a few levels deep (Toolbox nests by channel
/// and build: apps/PyCharm-P/ch-0/251.x/bin).
fn search(dir: &Path, word: &str, exe: &str, depth: usize, hits: &mut Vec<PathBuf>) {
    if depth > 4 {
        return;
    }
    let candidate = dir.join("bin").join(exe);
    if depth > 0 && candidate.is_file() {
        hits.push(candidate);
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten().take(200) {
        if !entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_lowercase();
        // At the top only folders named for the IDE; below them (channels, builds) anything.
        let named = name.contains(word) || (word == "intellij" && name.starts_with("idea"));
        if depth == 0 && !named {
            continue;
        }
        search(&entry.path(), word, exe, depth + 1, hits);
    }
}

/// The editors a folder's menus offer, in order: what the folder says it uses; when it says nothing, VS Code and every
/// JetBrains IDE installed here. A `.idea` that does not say which goes to whichever JetBrains IDEs are installed.
pub fn offered(folder: &Path) -> Vec<Editor> {
    choose(&detect(folder), &installed().iter().map(|(e, _)| *e).collect::<Vec<_>>())
}

fn choose(detected: &Detected, installed: &[Editor]) -> Vec<Editor> {
    let jetbrains_installed: Vec<Editor> = installed.iter().copied().filter(|e| *e != Editor::VsCode).collect();
    let mut out: Vec<Editor> = Vec::new();
    if detected.vscode {
        out.push(Editor::VsCode);
    }
    match detected.jetbrains {
        Some(Some(kind)) => out.push(kind),
        Some(None) => {
            if jetbrains_installed.is_empty() {
                out.extend([Editor::IntelliJ, Editor::PyCharm]);
            } else {
                out.extend(jetbrains_installed.iter().copied());
            }
        }
        None => {}
    }
    if out.is_empty() {
        out.push(Editor::VsCode);
        out.extend(jetbrains_installed.iter().copied());
    }
    out
}

/// For the window: `[{ id, name }]`.
pub fn offered_json(folder: &Path) -> Value {
    Value::Array(offered(folder).into_iter().map(|e| json!({ "id": e.id(), "name": e.name() })).collect())
}

/// Opens the folder in the editor. The folder is one the user added, passed as its own argument; never model text.
pub fn open(editor: Editor, folder: &str) -> Result<(), String> {
    if editor == Editor::VsCode {
        return if crate::system::open_in_vscode(folder) { Ok(()) } else { Err("VS Code's `code` command was not found on PATH.".into()) };
    }
    let launcher = installed()
        .iter()
        .find(|(e, _)| *e == editor)
        .map(|(_, l)| l.clone())
        .ok_or_else(|| format!("{} was not found on this computer (looked in Program Files, JetBrains Toolbox and PATH).", editor.name()))?;
    let started = match launcher {
        Launcher::Exe(path) => {
            let is_script = path.extension().map(|x| x.eq_ignore_ascii_case("cmd") || x.eq_ignore_ascii_case("bat")).unwrap_or(false);
            if is_script {
                Command::new("cmd.exe").arg("/d").arg("/c").arg(&path).arg(folder).creation_flags(CREATE_NO_WINDOW).spawn()
            } else {
                Command::new(&path).arg(folder).spawn()
            }
        }
        Launcher::Shell(name) => Command::new("cmd.exe").arg("/d").arg("/c").arg(name).arg(folder).creation_flags(CREATE_NO_WINDOW).spawn(),
    };
    started.map(|_| ()).map_err(|e| format!("{} could not be started: {e}", editor.name()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("fire-editors-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn reads_which_editor_a_folder_belongs_to() {
        let vs = temp("vs");
        std::fs::create_dir(vs.join(".vscode")).unwrap();
        assert_eq!(detect(&vs), Detected { vscode: true, jetbrains: None });

        let py = temp("py");
        std::fs::create_dir(py.join(".idea")).unwrap();
        std::fs::write(py.join(".idea").join("proj.iml"), r#"<module type="PYTHON_MODULE" version="4">"#).unwrap();
        assert_eq!(detect(&py), Detected { vscode: false, jetbrains: Some(Some(Editor::PyCharm)) });

        let java = temp("java");
        std::fs::create_dir(java.join(".idea")).unwrap();
        std::fs::write(java.join(".idea").join("misc.xml"), r#"<component project-jdk-type="JavaSDK" />"#).unwrap();
        assert_eq!(detect(&java).jetbrains, Some(Some(Editor::IntelliJ)));

        let ws = temp("ws");
        std::fs::write(ws.join("team.code-workspace"), "{}").unwrap();
        assert!(detect(&ws).vscode);
        for d in [vs, py, java, ws] {
            let _ = std::fs::remove_dir_all(d);
        }
    }

    #[test]
    fn offers_what_the_folder_says_else_both() {
        let all = [Editor::VsCode, Editor::IntelliJ, Editor::PyCharm];
        let none = Detected { vscode: false, jetbrains: None };
        assert_eq!(choose(&none, &all), vec![Editor::VsCode, Editor::IntelliJ, Editor::PyCharm]);
        assert_eq!(choose(&none, &[Editor::VsCode, Editor::PyCharm]), vec![Editor::VsCode, Editor::PyCharm]);
        let py = Detected { vscode: false, jetbrains: Some(Some(Editor::PyCharm)) };
        assert_eq!(choose(&py, &all), vec![Editor::PyCharm]);
        let both = Detected { vscode: true, jetbrains: Some(Some(Editor::IntelliJ)) };
        assert_eq!(choose(&both, &all), vec![Editor::VsCode, Editor::IntelliJ]);
        let idea = Detected { vscode: false, jetbrains: Some(None) };
        assert_eq!(choose(&idea, &[Editor::VsCode, Editor::PyCharm]), vec![Editor::PyCharm]);
        assert_eq!(choose(&idea, &[Editor::VsCode]), vec![Editor::IntelliJ, Editor::PyCharm]);
    }
}
