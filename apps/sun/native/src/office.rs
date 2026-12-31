//! `fire-fs office`: Excel and Outlook on this machine, for Light Code's Office tools.
//!
//! One JSON request per line on stdin, one JSON answer per line on stdout, for as long as the host keeps
//! the pipe open. A long-lived process keeps the COM handles warm, so attaching to a workbook somebody has
//! open is a lookup rather than a launch.
//!
//! ## Why Rust and not PowerShell
//!
//! This was a Windows PowerShell 5.1 script (`office/worker.ps1`) until the user asked for no PowerShell at
//! all: on managed machines a long-running `powershell.exe -ExecutionPolicy Bypass` reading stdin raised
//! security alerts. The behaviour is the script's, function for function - the comments below keep the
//! measurements that shaped it - and the calls are the same late-bound COM calls (office_com.rs).
//!
//! ## Why arguments never reach a command line
//!
//! Everything here is model-supplied text: sheet names, ranges, search terms. It arrives as JSON on stdin
//! and is only ever passed as an *argument* to a COM method. Nothing is evaluated as code. CLAUDE.md
//! section 16 requires this.
//!
//! ## What may start an application
//!
//! Nothing here starts Outlook. Excel is started only by `start_excel`, which only `excel.open` and
//! `excel.create` call - the user named a file, so there is nothing to guess at. Everything else attaches
//! to what is already running, because "the spreadsheet I have open" must never be answered by a second,
//! invisible copy holding a file lock.

use std::collections::{HashMap, HashSet};
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde_json::{json, Map, Value};

use crate::office_com::{self as com, Disp, Fail, Var, R};

/// The three codes that mean "not this instant", retried; everything else is raised at once.
///   0x80010001 RPC_E_CALL_REJECTED - busy, editing a cell, or a dialog is up
///   0x8001010A RPC_E_SERVERCALL_RETRYLATER - the message filter says come back
///   0x800AC472 VBA_E_IGNORE - Excel refusing automation mid-recalculation
const TRANSIENT: &[&str] = &["0x80010001", "0x8001010A", "0x800AC472"];
/// The application went away between requests (closed or restarted): reconnect once.
const DISCONNECTED: &[&str] = &["0x80010108", "0x800706BA", "0x800706BE"];

const EXCEL: &str = "Excel.Application";
const OUTLOOK: &str = "Outlook.Application";

/// Extensions Excel registers a document moniker under. Filtered first, so only Excel documents are ever
/// bound - binding an arbitrary ROT entry could reach into another application entirely.
const EXCEL_EXTENSIONS: &[&str] = &[".xls", ".xlsx", ".xlsm", ".xlsb", ".xlt", ".xltx", ".xltm", ".xlam", ".xla", ".csv"];

macro_rules! bail {
    ($($t:tt)*) => { return Err(Fail::Msg(format!($($t)*))) };
}

pub fn run() {
    if !com::start() {
        eprintln!("COM message filter not registered; busy Office calls will be retried less patiently.");
    }
    let mut worker = Worker::default();
    let stdin = std::io::stdin();
    let mut out = std::io::stdout();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<Value>(&line) {
            Err(e) => json!({ "id": Value::Null, "ok": false, "error": format!("The request was not valid JSON: {e}") }),
            Ok(request) => {
                let id = request.get("id").cloned().unwrap_or(Value::Null);
                let op = s(&request, "op");
                match worker.with_retry(&request) {
                    Ok(result) => json!({ "id": id, "ok": true, "result": result }),
                    Err(e) => {
                        // Errors come back as data, never as a crashed process: one bad range should not take
                        // down a session that took a second to attach and holds the user's open workbook.
                        let advice = advice(&e.code(), &op);
                        json!({ "id": id, "ok": false, "error": if advice.is_empty() { e.text() } else { advice } })
                    }
                }
            }
        };
        let _ = writeln!(out, "{response}");
        let _ = out.flush();
    }
}

// ─── Request fields ──────────────────────────────────────────────────────────

/// `[string]$Request.x`: null and absent are empty.
fn s(r: &Value, key: &str) -> String {
    match r.get(key) {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(t)) => t.clone(),
        Some(Value::Bool(b)) => if *b { "True".into() } else { "False".into() },
        Some(other) => other.to_string(),
    }
}
fn blank(text: &str) -> bool {
    text.trim().is_empty()
}
/// `$null -ne $Request.x`.
fn present(r: &Value, key: &str) -> bool {
    !matches!(r.get(key), None | Some(Value::Null))
}
/// `if ($Request.x)`: PowerShell's idea of true.
fn truthy(r: &Value, key: &str) -> bool {
    match r.get(key) {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().map(|f| f != 0.0).unwrap_or(false),
        Some(Value::String(t)) => !t.is_empty(),
        Some(Value::Array(a)) => !a.is_empty(),
        Some(Value::Object(_)) => true,
    }
}
/// `$Request.x -eq $true`.
fn is_true(r: &Value, key: &str) -> bool {
    matches!(r.get(key), Some(Value::Bool(true)))
}
fn int(r: &Value, key: &str) -> Option<i64> {
    match r.get(key)? {
        Value::Number(n) => n.as_i64().or_else(|| n.as_f64().map(|f| f.round() as i64)),
        Value::String(t) => t.trim().parse::<f64>().ok().map(|f| f.round() as i64),
        Value::Bool(b) => Some(*b as i64),
        _ => None,
    }
}
fn num(r: &Value, key: &str) -> Option<f64> {
    match r.get(key)? {
        Value::Number(n) => n.as_f64(),
        Value::String(t) => t.trim().parse::<f64>().ok(),
        _ => None,
    }
}
/// `@($Request.x)` for a list field.
fn list(r: &Value, key: &str) -> Vec<Value> {
    match r.get(key) {
        None | Some(Value::Null) => Vec::new(),
        Some(Value::Array(a)) => a.clone(),
        Some(other) => vec![other.clone()],
    }
}
/// A JSON value as an argument to Office.
fn json_var(v: &Value) -> Var {
    match v {
        Value::Null => Var::Empty,
        Value::Bool(b) => Var::Bool(*b),
        Value::Number(n) => match n.as_i64() {
            Some(i) => Var::Int(i),
            None => Var::Num(n.as_f64().unwrap_or(0.0)),
        },
        Value::String(t) => Var::Str(t.clone()),
        other => Var::Str(other.to_string()),
    }
}
fn bool_var(b: bool) -> Var {
    Var::Bool(b)
}

// ─── Values to JSON ──────────────────────────────────────────────────────────

/// Excel's error values as the text a person sees in the cell.
///
/// An error arrives over COM as a signed integer - #N/A is -2146826246 - which is meaningless to anyone
/// reading it and, worse, looks like a number a formula produced. The low word is the xlCVError constant,
/// and that maps to the familiar names: 2000 #NULL!, 2007 #DIV/0!, 2015 #VALUE!, 2023 #REF!, 2029 #NAME?,
/// 2036 #NUM!, 2042 #N/A, 2043 #GETTING_DATA.
fn excel_error_name(code: i32) -> Option<&'static str> {
    if code >= 0 {
        return None;
    }
    Some(match code & 0xFFFF {
        2000 => "#NULL!",
        2007 => "#DIV/0!",
        2015 => "#VALUE!",
        2023 => "#REF!",
        2029 => "#NAME?",
        2036 => "#NUM!",
        2042 => "#N/A",
        2043 => "#GETTING_DATA",
        _ => return None,
    })
}

/// `Convert-ExcelValue`, then JSON.
fn cell_json(v: &Var) -> Value {
    match v {
        Var::Error(code) => match excel_error_name(*code) {
            Some(name) => json!(name),
            None => json!(code),
        },
        Var::Int(i) => match excel_error_name(*i as i32) {
            Some(name) if *i < 0 && *i >= i32::MIN as i64 => json!(name),
            _ => json!(i),
        },
        other => plain_json(other),
    }
}

fn plain_json(v: &Var) -> Value {
    match v {
        Var::Empty | Var::Null | Var::Missing | Var::Other(_) | Var::Obj(_) => Value::Null,
        Var::Bool(b) => json!(b),
        Var::Int(i) => json!(i),
        Var::Num(n) => {
            if n.fract() == 0.0 && n.abs() < 9.0e15 {
                json!(*n as i64)
            } else {
                json!(n)
            }
        }
        Var::Str(t) => json!(t),
        Var::Date(d) => json!(com::ole_date_text(*d)),
        Var::Error(e) => json!(e),
        Var::Grid(rows) => Value::Array(rows.iter().map(|r| Value::Array(r.iter().map(cell_json).collect())).collect()),
        Var::List(items) => Value::Array(items.iter().map(cell_json).collect()),
    }
}

/// A cell's value as text after error names are applied, as `[string](Convert-ExcelValue ...)` gave.
fn cell_text(v: &Var) -> String {
    match cell_json(v) {
        Value::String(t) => t,
        Value::Null => String::new(),
        other => match v {
            Var::Num(n) => com::num_text(*n),
            _ => other.to_string(),
        },
    }
}

// ─── Dates (Outlook) ─────────────────────────────────────────────────────────

/// Local wall-clock parts to a UTC unix time, through Windows' own time zone rules.
fn local_to_unix_ms(y: i64, mo: u32, d: u32, h: u32, mi: u32, sec: u32) -> Option<i64> {
    use windows_sys::Win32::Foundation::SYSTEMTIME;
    use windows_sys::Win32::System::Time::TzSpecificLocalTimeToSystemTime;
    let local = SYSTEMTIME { wYear: y as u16, wMonth: mo as u16, wDayOfWeek: 0, wDay: d as u16, wHour: h as u16, wMinute: mi as u16, wSecond: sec as u16, wMilliseconds: 0 };
    let mut utc: SYSTEMTIME = unsafe { std::mem::zeroed() };
    if unsafe { TzSpecificLocalTimeToSystemTime(std::ptr::null(), &local, &mut utc) } == 0 {
        return None;
    }
    let days = com::days_from_civil(utc.wYear as i64, utc.wMonth as u32, utc.wDay as u32);
    Some(((days * 86_400) + utc.wHour as i64 * 3600 + utc.wMinute as i64 * 60 + utc.wSecond as i64) * 1000)
}

/// A UTC unix time as local wall-clock parts.
fn unix_ms_to_local(ms: i64) -> Option<(i64, u32, u32, u32, u32, u32)> {
    use windows_sys::Win32::Foundation::SYSTEMTIME;
    use windows_sys::Win32::System::Time::SystemTimeToTzSpecificLocalTime;
    let secs = ms.div_euclid(1000);
    let (y, mo, d) = com::civil_from_days(secs.div_euclid(86_400));
    let rest = secs.rem_euclid(86_400);
    let utc = SYSTEMTIME { wYear: y as u16, wMonth: mo as u16, wDayOfWeek: 0, wDay: d as u16, wHour: (rest / 3600) as u16, wMinute: ((rest % 3600) / 60) as u16, wSecond: (rest % 60) as u16, wMilliseconds: 0 };
    let mut local: SYSTEMTIME = unsafe { std::mem::zeroed() };
    if unsafe { SystemTimeToTzSpecificLocalTime(std::ptr::null(), &utc, &mut local) } == 0 {
        return None;
    }
    Some((local.wYear as i64, local.wMonth as u32, local.wDay as u32, local.wHour as u32, local.wMinute as u32, local.wSecond as u32))
}

fn now_unix_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// `yyyy-MM-dd HH:mm`, the locale-independent form DASL takes.
fn dasl_time(parts: (i64, u32, u32, u32, u32, u32)) -> String {
    let (y, mo, d, h, mi, _) = parts;
    format!("{y:04}-{mo:02}-{d:02} {h:02}:{mi:02}")
}

/// A date the model wrote ("2026-03-01", "2026-03-01T09:30", "2026-03-01 09:30:00") as local parts.
fn parse_local_date(text: &str) -> R<(i64, u32, u32, u32, u32, u32)> {
    let t = text.trim();
    let (date, time) = match t.find(['T', ' ']) {
        Some(i) => (&t[..i], t[i + 1..].trim()),
        None => (t, ""),
    };
    let bits: Vec<&str> = date.split(['-', '/']).collect();
    let bad = || Fail::Msg(format!("Could not read the date '{text}'. Give it as 2026-03-01."));
    if bits.len() != 3 {
        return Err(bad());
    }
    let y: i64 = bits[0].parse().map_err(|_| bad())?;
    let mo: u32 = bits[1].parse().map_err(|_| bad())?;
    let d: u32 = bits[2].parse().map_err(|_| bad())?;
    if !(1..=12).contains(&mo) || !(1..=31).contains(&d) {
        return Err(bad());
    }
    let time = time.trim_end_matches('Z');
    let tb: Vec<u32> = if time.is_empty() { Vec::new() } else { time.split(':').map(|p| p.split('.').next().unwrap_or("0").parse().unwrap_or(0)).collect() };
    Ok((y, mo, d, *tb.first().unwrap_or(&0), *tb.get(1).unwrap_or(&0), *tb.get(2).unwrap_or(&0)))
}

fn add_days(parts: (i64, u32, u32, u32, u32, u32), days: i64) -> (i64, u32, u32, u32, u32, u32) {
    let (y, mo, d) = com::civil_from_days(com::days_from_civil(parts.0, parts.1, parts.2) + days);
    (y, mo, d, parts.3, parts.4, parts.5)
}

// ─── Errors a person can act on ──────────────────────────────────────────────

/// Turns a COM failure into something a person can act on. "Call was rejected by callee" tells the user
/// nothing about their spreadsheet; naming the cause and what to do is the difference between a bug report
/// and a fix.
fn advice(code: &str, op: &str) -> String {
    if op.starts_with("outlook.") {
        return match code {
            "0x80010001" => format!("Outlook stayed busy for the whole time allowed ({op}) - usually sending, receiving or syncing a large mailbox, or a window in Outlook is waiting for a click. Try again once it settles."),
            "0x8001010A" => format!("Outlook stayed busy for the whole time allowed and kept asking to be called back ({op}). It is usually syncing; try again in a minute."),
            "0x80010108" => format!("Outlook was closed or restarted while this ran ({op}). Try again - it reconnects on its own."),
            "0x800706BA" => format!("Outlook stopped responding to automation ({op}). If it has frozen, restart it, then try again."),
            "0x800401E3" => format!("Outlook is not running, or is not reachable from here ({op}). Open Outlook, then try again."),
            _ => String::new(),
        };
    }
    match code {
        "0x80010001" => format!("Excel would not accept the request ({op}). It is busy: most often a cell is open for editing, or a dialog is waiting. Press Escape in Excel, click away from any cell being edited, and try again."),
        "0x8001010A" => format!("Excel is busy and asked to be called back later ({op}). It may be recalculating or opening a large workbook. Wait for it to settle and try again."),
        "0x800AC472" => format!("Excel refused automation while it was recalculating ({op}). Let the calculation finish and try again."),
        "0x800401E3" => format!("Excel is not running, or is not reachable from here ({op})."),
        _ => String::new(),
    }
}

/// Why the attach failed, distinguished rather than guessed. Saying "open it first" to somebody looking at
/// an open spreadsheet destroys trust in every later answer, so the process list is checked: running and
/// still unreachable is a different problem, named as the likely one rather than asserted.
fn attach_failure_message(prog_id: &str) -> String {
    let (image, friendly) = if prog_id == EXCEL { ("excel.exe", "Excel") } else { ("outlook.exe", "Outlook") };
    if com::process_count(image) > 0 {
        return format!(
            "{friendly} is running, but this could not connect to it. The usual cause is that the two are at different privilege levels - if VS Code is running as administrator and {friendly} is not, or the other way round, Windows keeps them apart. Starting both the same way normally fixes it. A modal dialog open in {friendly} can also block the connection. This deliberately will not start a second copy."
        );
    }
    format!("{prog_id} is not running on this machine. Open it and try again - this deliberately will not start it for you, because starting it can take a minute and may put a dialog on your screen.")
}

// ─── The worker ──────────────────────────────────────────────────────────────

/// What a composed message ended up with.
struct Composed {
    attached: Vec<String>,
    inline: Vec<String>,
    missing: Vec<String>,
    unresolved: Vec<String>,
}

/// A message filled in, on an Outlook that is already running (attached, never launched), neither shown nor sent.
/// Recipients are resolved so an unknown name is reported now, and left in place.
/// Attachments are added before the body: an inline image is an attachment with a content id the HTML
/// points at, and the other order renders as a broken picture.
fn compose_mail(app: &Disp, r: &Value) -> R<(Disp, Composed)> {
    let mail = app.obj_with("CreateItem", &[Var::Int(0)])?; // olMailItem
    let mut unresolved = Vec::new();
    // olTo = 1, olCC = 2, olBCC = 3.
    for (key, kind) in [("to", 1), ("cc", 2), ("bcc", 3)] {
        for address in list(r, key) {
            let text = match &address {
                Value::String(t) => t.trim().to_string(),
                Value::Null => continue,
                other => other.to_string(),
            };
            if text.is_empty() {
                continue;
            }
            let recipient = mail.obj("Recipients")?.obj_with("Add", &[Var::Str(text.clone())])?;
            recipient.put("Type", Var::Int(kind))?;
            if !recipient.call("Resolve", &[])?.truthy() {
                unresolved.push(text);
            }
        }
    }
    if present(r, "subject") {
        mail.put("Subject", Var::Str(s(r, "subject")))?;
    }
    let mut attached = Vec::new();
    let mut missing = Vec::new();
    let mut inline = Vec::new();
    for file in list(r, "attachments") {
        let path = file.as_str().unwrap_or_default().to_string();
        if blank(&path) {
            continue;
        }
        if !Path::new(&path).exists() {
            missing.push(path);
            continue;
        }
        mail.obj("Attachments")?.call("Add", &[Var::Str(absolute(&path))])?;
        attached.push(file_name(&path));
    }
    for image in list(r, "inlineImages") {
        let path = s(&image, "path");
        if blank(&path) {
            continue;
        }
        if !Path::new(&path).exists() {
            missing.push(path);
            continue;
        }
        let item = mail.obj("Attachments")?.obj_with("Add", &[Var::Str(absolute(&path))])?;
        let mut cid = s(&image, "cid");
        if blank(&cid) {
            cid = format!("img{}", inline.len() + 1);
        }
        // PR_ATTACH_CONTENT_ID_W makes it an embedded picture rather than a paperclip. Refused on some
        // stores; an ordinary attachment is a far better outcome than no draft, and it is reported.
        let set = item.obj("PropertyAccessor").and_then(|pa| pa.call("SetProperty", &[Var::Str("http://schemas.microsoft.com/mapi/proptag/0x3712001F".into()), Var::Str(cid.clone())]));
        match set {
            Ok(_) => inline.push(cid),
            Err(_) => attached.push(file_name(&path)),
        }
    }
    let body = s(r, "body");
    if is_true(r, "html") {
        mail.put("HTMLBody", Var::Str(body))?;
    } else {
        mail.put("Body", Var::Str(body))?;
    }
    Ok((mail, Composed { attached, inline, missing, unresolved }))
}

#[derive(Default)]
struct Worker {
    /// Cached between requests. Reconnecting per call would take a second each time and, worse, could
    /// launch a second Excel while the user is looking at the first.
    apps: HashMap<String, Disp>,
}

/// A workbook found by name, with the instance that holds it.
struct Found {
    app: Disp,
    workbook: Disp,
}

impl Worker {
    /// Retried as a whole rather than each COM call: a rejected call leaves nothing half-done - Office
    /// declined to start it - so repeating the operation is safe, and wrapping here covers every op,
    /// including ones added later. Backed off rather than hammered: somebody typing into a cell holds Excel
    /// for seconds.
    fn with_retry(&mut self, request: &Value) -> R<Value> {
        let attempts = 5;
        let mut delay_ms = 200u64;
        let mut attempt = 1;
        loop {
            match self.dispatch(request) {
                Ok(v) => return Ok(v),
                Err(e) => {
                    let code = e.code();
                    // Closed or restarted since the last request: forget the dead handle and go again, once.
                    if attempt == 1 && DISCONNECTED.contains(&code.as_str()) {
                        self.apps.clear();
                        attempt += 1;
                        continue;
                    }
                    if attempt >= attempts || !TRANSIENT.contains(&code.as_str()) {
                        return Err(e);
                    }
                    std::thread::sleep(Duration::from_millis(delay_ms));
                    delay_ms = (delay_ms * 2).min(2000);
                    attempt += 1;
                }
            }
        }
    }

    fn dispatch(&mut self, r: &Value) -> R<Value> {
        match s(r, "op").as_str() {
            "ping" => Ok(json!({ "ok": true })),
            "excel.open" => self.excel_open(r),
            "excel.sessions" => self.excel_sessions(),
            "excel.diagnose" => self.excel_diagnose(),
            "excel.readRange" => self.excel_read_range(r),
            "excel.writeRange" => self.excel_write_range(r),
            "excel.create" => self.excel_create(r),
            "excel.save" => self.excel_save(r),
            "excel.sheets" => self.excel_sheets(r),
            "excel.trace" => self.excel_trace(r),
            "excel.listMacros" => self.excel_list_macros(r),
            "excel.readMacro" => self.excel_read_macro(r),
            "excel.writeMacro" => self.excel_write_macro(r),
            "excel.runMacro" => self.excel_run_macro(r),
            "excel.evaluate" => self.excel_evaluate(r),
            "excel.calculate" => self.excel_calculate(r),
            "excel.rangeShape" => self.excel_range_shape(r),
            "excel.chart" => self.excel_chart(r),
            "excel.pivot" => self.excel_pivot(r),
            "outlook.folders" => self.outlook_folders(r),
            "outlook.validateFolder" => self.outlook_validate_folder(r),
            "outlook.harvest" => self.outlook_harvest(r),
            "outlook.createDraft" => self.outlook_create_draft(r),
            "outlook.send" => self.outlook_send(r),
            "outlook.display" => self.outlook_display(r),
            "outlook.search" => self.outlook_search(r),
            "outlook.read" => self.outlook_read(r),
            other => bail!("Unknown operation '{other}'."),
        }
    }

    // ─── Reaching Office ────────────────────────────────────────────────────

    /// A running Office application. Attach-only for everything but opening a named workbook: the feature
    /// is about the session someone already has in front of them. Outlook is stricter still - creating its
    /// object *starts* Outlook, which was measured hanging for a full 60 second timeout.
    fn office_app(&mut self, prog_id: &str) -> R<Disp> {
        if let Some(app) = self.apps.get(prog_id).cloned() {
            // Touching it proves the handle is still alive. Busy is not gone: dropping the handle here sent a
            // busy Outlook through a fresh attach - which a busy Outlook also refuses - and reported it as not
            // running. Keep it and let the retry wait the busy spell out.
            match app.get("Version") {
                Ok(_) => return Ok(app),
                Err(e) if TRANSIENT.contains(&e.code().as_str()) => return Err(e),
                Err(_) => {
                    self.apps.remove(prog_id);
                }
            }
        }
        let app = match com::active_object(prog_id) {
            Ok(app) => app,
            Err(_) => {
                // Excel frequently does not register its Application object even while running; the open
                // workbook is registered, and leads to the same application.
                let via_rot = if prog_id == EXCEL { excel_via_rot() } else { None };
                match via_rot {
                    Some(app) => app,
                    None => return Err(Fail::Msg(attach_failure_message(prog_id))),
                }
            }
        };
        self.apps.insert(prog_id.to_string(), app.clone());
        Ok(app)
    }

    /// The one place Excel may be started: `excel.open` and `excel.create`, where the user named a file.
    fn start_excel(&mut self) -> R<(Disp, bool)> {
        match self.office_app(EXCEL) {
            Ok(app) => Ok((app, false)),
            Err(_) => {
                let app = com::create_object(EXCEL)?;
                self.apps.insert(EXCEL.to_string(), app.clone());
                Ok((app, true))
            }
        }
    }

    /// Finds a workbook by name across every running Excel. Searching one instance is why a workbook in a
    /// second window once reported as not open. Exact first, then case-insensitively, because nobody types a
    /// file name back exactly as Windows stored it.
    fn find_workbook(&mut self, name: &str) -> R<Found> {
        let instances = excel_instances();
        if instances.is_empty() {
            return Err(Fail::Msg(attach_failure_message(EXCEL)));
        }
        if blank(name) {
            for app in &instances {
                let active = (|| -> R<Option<Disp>> {
                    if app.obj("Workbooks")?.count()? > 0 {
                        return app.maybe_obj("ActiveWorkbook");
                    }
                    Ok(None)
                })();
                if let Ok(Some(workbook)) = active {
                    return Ok(Found { app: app.clone(), workbook });
                }
            }
            bail!("No workbook is open in Excel.");
        }
        let mut available = Vec::new();
        for app in &instances {
            if let Ok(books) = app.obj("Workbooks").and_then(|w| w.each()) {
                for wb in books {
                    let n = wb.str("Name").unwrap_or_default();
                    let full = wb.str("FullName").unwrap_or_default();
                    available.push(n.clone());
                    if n == name || full == name {
                        return Ok(Found { app: app.clone(), workbook: wb });
                    }
                }
            }
        }
        for app in &instances {
            if let Ok(books) = app.obj("Workbooks").and_then(|w| w.each()) {
                for wb in books {
                    let n = wb.str("Name").unwrap_or_default();
                    let full = wb.str("FullName").unwrap_or_default();
                    if n.eq_ignore_ascii_case(name) || full.eq_ignore_ascii_case(name) {
                        return Ok(Found { app: app.clone(), workbook: wb });
                    }
                }
            }
        }
        let listed = if available.is_empty() { " Nothing is open.".to_string() } else { format!(" Open now: {}.", available.join(", ")) };
        bail!("No open workbook named '{name}'.{listed} Call excel_sessions to see what is open.")
    }

    /// The workbook a request names, reached through every instance. The attach (and its message) happens
    /// first so a closed Excel is reported as closed.
    fn workbook(&mut self, r: &Value) -> R<Found> {
        self.office_app(EXCEL)?;
        self.find_workbook(&s(r, "workbook"))
    }

    // ─── Excel: sessions and diagnosis ──────────────────────────────────────

    fn excel_sessions(&mut self) -> R<Value> {
        let instances = excel_instances();
        if instances.is_empty() {
            return Err(Fail::Msg(attach_failure_message(EXCEL)));
        }
        let mut sessions = Vec::new();
        let mut version = String::new();
        for (index, app) in instances.iter().enumerate() {
            // One unreachable instance must not hide the others: a Protected View window in particular
            // refuses most of its object model, and reporting the rest is right.
            let _ = (|| -> R<()> {
                if version.is_empty() {
                    version = app.str("Version")?;
                }
                let active = app.maybe_obj("ActiveWorkbook").ok().flatten().and_then(|w| w.str("Name").ok()).unwrap_or_default();
                for wb in app.obj("Workbooks")?.each()? {
                    let name = wb.str("Name")?;
                    sessions.push(json!({
                        "name": name,
                        "fullName": wb.str("FullName")?,
                        "saved": wb.flag("Saved")?,
                        "sheets": sheet_names(&wb)?,
                        "active": name == active,
                        "instance": index + 1,
                        "readOnly": wb.flag("ReadOnly")?,
                    }));
                }
                Ok(())
            })();
        }
        Ok(json!({ "workbooks": sessions, "version": version, "instances": instances.len() }))
    }

    /// A report on why Excel automation is or is not working here. It reads state and changes nothing, so it
    /// is safe at any time - including while Excel is mid-edit, which it reports rather than failing on.
    fn excel_diagnose(&mut self) -> R<Value> {
        let processes = com::process_count("excel.exe");
        let mut report = Map::new();
        report.insert("excelProcesses".into(), json!(processes));
        report.insert("windowTitles".into(), json!(com::excel_window_titles()));
        report.insert("weAreElevated".into(), json!(com::elevated()));
        let user = match (std::env::var("USERDOMAIN"), std::env::var("USERNAME")) {
            (Ok(d), Ok(u)) => format!("{d}\\{u}"),
            (_, Ok(u)) => u,
            _ => String::new(),
        };
        report.insert("user".into(), json!(user));
        report.insert(
            "getActiveObject".into(),
            json!(match com::active_object(EXCEL) {
                Ok(_) => "reached one instance".to_string(),
                Err(e) => format!("failed: {}", e.code()),
            }),
        );
        let rot = com::running_object_names().iter().filter(|n| EXCEL_EXTENSIONS.contains(&extension(n).as_str())).count();
        report.insert("rotExcelDocuments".into(), json!(rot));
        let instances = excel_instances();
        report.insert("instancesReached".into(), json!(instances.len()));

        let mut details = Vec::new();
        for (index, app) in instances.iter().enumerate() {
            let mut entry = Map::new();
            entry.insert("instance".into(), json!(index + 1));
            entry.insert("version".into(), json!(app.str("Version").unwrap_or_else(|_| "unreadable".into())));
            // One deliberately trivial call: if Excel is mid-edit this is exactly the rejection the user is
            // hitting, and saying so is the whole reason this exists.
            match app.get("Ready") {
                Ok(_) => {
                    entry.insert("acceptingCalls".into(), json!(true));
                }
                Err(e) => {
                    entry.insert("acceptingCalls".into(), json!(false));
                    entry.insert("rejectionCode".into(), json!(e.code()));
                }
            }
            match app.obj("Workbooks").and_then(|w| w.each()) {
                Ok(books) => {
                    entry.insert("workbooks".into(), json!(books.iter().map(|b| b.str("Name").unwrap_or_default()).collect::<Vec<_>>()));
                }
                Err(_) => {
                    entry.insert("workbooks".into(), json!([]));
                    entry.insert("workbooksUnreadable".into(), json!(true));
                }
            }
            // Trust Center: VBProject is *null* rather than an error when access is off - the trap that once
            // made every workbook report as having no VBA at all.
            if let Ok(first) = app.obj("Workbooks").and_then(|w| w.item(1)) {
                let project = first.get("VBProject").ok();
                entry.insert("vbaAccessible".into(), json!(matches!(project, Some(Var::Obj(_)))));
            }
            details.push(Value::Object(entry));
        }

        let mut advice_lines: Vec<String> = Vec::new();
        if processes == 0 {
            advice_lines.push("Excel is not running. Open the workbook and try again.".into());
        } else if instances.is_empty() {
            advice_lines.push("Excel is running but cannot be reached. The usual cause is a privilege mismatch: if VS Code runs as administrator and Excel does not, or the other way round, Windows keeps them apart. Start both the same way.".into());
        } else if instances.len() < processes {
            advice_lines.push("Some Excel processes could not be reached. A window in Protected View refuses automation; open the workbook properly (Enable Editing) if it is one of those.".into());
        }
        for entry in &details {
            let n = entry["instance"].to_string();
            if entry.get("acceptingCalls") == Some(&json!(false)) {
                advice_lines.push(format!("Instance {n} is refusing calls right now ({}). A cell is probably open for editing, or a dialog is waiting. Press Escape in Excel.", entry["rejectionCode"].as_str().unwrap_or("")));
            }
            if entry.get("vbaAccessible") == Some(&json!(false)) {
                advice_lines.push(format!("Instance {n} will not expose its VBA project. Turn on File > Options > Trust Center > Trust Center Settings > Macro Settings > \"Trust access to the VBA project object model\" if you need macro tools."));
            }
        }
        if advice_lines.is_empty() {
            advice_lines.push("Excel is reachable and answering. If a specific tool still fails, the problem is in that tool rather than in the connection.".into());
        }
        report.insert("instances".into(), Value::Array(details));
        report.insert("advice".into(), json!(advice_lines));
        Ok(Value::Object(report))
    }

    // ─── Excel: opening, creating, saving ───────────────────────────────────

    /// Opening a named workbook, one of the two places Excel may be started. Macros are disabled while it
    /// opens (AutomationSecurity 3, msoAutomationSecurityForceDisable), so opening a file to investigate it
    /// cannot run its Workbook_Open; Excel is made visible, because a hidden process holding the user's file
    /// is exactly what attach-only exists to avoid.
    fn excel_open(&mut self, r: &Value) -> R<Value> {
        let path = s(r, "path");
        if blank(&path) {
            bail!("No path was given.");
        }
        if !Path::new(&path).exists() {
            bail!("There is no file at '{path}'.");
        }
        let full = absolute(&path);
        let read_only = if present(r, "readOnly") { truthy(r, "readOnly") } else { true };
        let (app, started) = self.start_excel()?;

        // Already open is the common case when someone asks twice, and reopening would either be refused by
        // Excel or quietly discard their unsaved edits.
        for existing in app.obj("Workbooks")?.each()? {
            if existing.str("FullName")? == full {
                return Ok(json!({
                    "workbook": existing.str("Name")?,
                    "fullName": existing.str("FullName")?,
                    "sheets": sheet_names(&existing)?,
                    "opened": false,
                    "started": false,
                    "readOnly": existing.flag("ReadOnly")?,
                }));
            }
        }
        app.put("Visible", bool_var(true))?;
        let previous_security = app.get("AutomationSecurity")?;
        // 3 is msoAutomationSecurityForceDisable: macros do not run, whatever the file asks for.
        app.put("AutomationSecurity", Var::Int(3))?;
        // UpdateLinks 0 stops the "update links?" prompt, which nobody is present to answer.
        let opened = app.obj("Workbooks").and_then(|w| w.obj_with("Open", &[Var::Str(full.clone()), Var::Int(0), bool_var(read_only)]));
        let _ = app.put("AutomationSecurity", previous_security);
        let wb = opened?;
        Ok(json!({
            "workbook": wb.str("Name")?,
            "fullName": wb.str("FullName")?,
            "sheets": sheet_names(&wb)?,
            "opened": true,
            "started": started,
            "readOnly": wb.flag("ReadOnly")?,
        }))
    }

    /// Creates a workbook and saves it to a path - the other place Excel may be started. It saves at once
    /// because a workbook that does not exist yet has nothing to lose, and it will not write over an existing
    /// file unless asked in so many words: SaveAs would do it without a murmur once alerts are off.
    fn excel_create(&mut self, r: &Value) -> R<Value> {
        let path = s(r, "path");
        if blank(&path) {
            bail!("No path was given.");
        }
        // Resolved against nothing: the caller has already confined it.
        if !Path::new(&path).is_absolute() {
            bail!("'{path}' is not a full path.");
        }
        let format = excel_format(&path)?;
        let overwrite = present(r, "overwrite") && truthy(r, "overwrite");
        let existed = Path::new(&path).exists();
        if existed && !overwrite {
            bail!("There is already a file at '{path}'. Ask for overwrite if replacing it is intended.");
        }
        check_folder(&path)?;
        let (app, started) = self.start_excel()?;
        app.put("Visible", bool_var(true))?;
        let names: Vec<String> = list(r, "sheets").iter().map(|v| v.as_str().map(str::to_string).unwrap_or_else(|| v.to_string())).collect();

        let wb = app.obj("Workbooks")?.obj("Add")?;
        let made = (|| -> R<()> {
            if !names.is_empty() {
                // The first sheet is renamed rather than added-then-deleted, so a new workbook never passes
                // through a state with two sheets one of which is about to vanish.
                wb.obj("Worksheets")?.item(1)?.put("Name", Var::Str(names[0].clone()))?;
                for name in &names[1..] {
                    let sheets = wb.obj("Worksheets")?;
                    let last = sheets.item(sheets.count()?)?;
                    sheets.obj_with("Add", &[Var::Missing, Var::Obj(last)])?.put("Name", Var::Str(name.clone()))?;
                }
            }
            without_alerts(&app, || wb.call("SaveAs", &[Var::Str(path.clone()), format.clone()]).map(|_| ()))
        })();
        if let Err(e) = made {
            // A workbook that could not be saved must not be left open and untitled: the next call would find a
            // stray Book1 and the user would be looking at a window nobody asked for.
            let _ = without_alerts(&app, || wb.call("Close", &[bool_var(false)]).map(|_| ()));
            return Err(e);
        }
        Ok(json!({
            "workbook": wb.str("Name")?,
            "fullName": wb.str("FullName")?,
            "sheets": sheet_names(&wb)?,
            "started": started,
            "replaced": existed,
        }))
    }

    /// Saves an open workbook, optionally to a new path. Separate from every write on purpose: the writes
    /// leave the workbook dirty so closing without saving is the undo.
    fn excel_save(&mut self, r: &Value) -> R<Value> {
        let Found { app, workbook: wb } = self.workbook(r)?;
        let was_dirty = !wb.flag("Saved")?;
        let path = s(r, "path");
        if blank(&path) {
            let name = wb.str("Name")?;
            if wb.flag("ReadOnly")? {
                bail!("'{name}' is open read-only, so it cannot be saved in place. Give a path to save a copy instead.");
            }
            // A workbook never saved has no path: Save() on one opens the Save As dialog and, with alerts off,
            // blocks until the tool times out. A sentence is better than a timeout that points at nothing.
            if wb.str("Path")?.is_empty() {
                bail!("'{name}' has never been saved, so there is nowhere to save it. Give a path.");
            }
            without_alerts(&app, || wb.call("Save", &[]).map(|_| ()))?;
            return Ok(json!({ "workbook": name, "fullName": wb.str("FullName")?, "savedAs": false, "wasDirty": was_dirty, "replaced": false }));
        }
        if !Path::new(&path).is_absolute() {
            bail!("'{path}' is not a full path.");
        }
        let format = excel_format(&path)?;
        let overwrite = present(r, "overwrite") && truthy(r, "overwrite");
        let existed = Path::new(&path).exists();
        if existed && !overwrite {
            bail!("There is already a file at '{path}'. Ask for overwrite if replacing it is intended.");
        }
        check_folder(&path)?;
        without_alerts(&app, || wb.call("SaveAs", &[Var::Str(path.clone()), format.clone()]).map(|_| ()))?;
        Ok(json!({ "workbook": wb.str("Name")?, "fullName": wb.str("FullName")?, "savedAs": true, "wasDirty": was_dirty, "replaced": existed }))
    }

    /// Adding, renaming, deleting, copying and reordering sheets. Nothing here saves: a structural change is
    /// exactly as reversible as a cell write - close without saving.
    fn excel_sheets(&mut self, r: &Value) -> R<Value> {
        let Found { app, workbook: wb } = self.workbook(r)?;
        let action = s(r, "action");
        let before = sheet_names(&wb)?;
        let book = wb.str("Name")?;
        let sheets = wb.obj("Worksheets")?;
        let clamp = |sheets: &Disp| -> R<i64> {
            let count = sheets.count()?;
            Ok(int(r, "position").unwrap_or(1).clamp(1, count.max(1)))
        };
        match action.as_str() {
            "list" => {}
            "add" => {
                let name = s(r, "sheet");
                if blank(&name) {
                    bail!("No sheet name was given to add.");
                }
                if before.contains(&name) {
                    bail!("'{book}' already has a sheet called '{name}'.");
                }
                // Added at the end unless a position is given: appending is what "add a sheet" means.
                let last = sheets.item(sheets.count()?)?;
                let sheet = sheets.obj_with("Add", &[Var::Missing, Var::Obj(last)])?;
                sheet.put("Name", Var::Str(name))?;
                if present(r, "position") {
                    let index = clamp(&sheets)?;
                    if index == 1 {
                        sheet.call("Move", &[Var::Obj(sheets.item(1)?)])?;
                    } else {
                        sheet.call("Move", &[Var::Missing, Var::Obj(sheets.item(index - 1)?)])?;
                    }
                }
            }
            "rename" => {
                let sheet = worksheet(&wb, &s(r, "sheet"))?;
                let name = s(r, "newName");
                if blank(&name) {
                    bail!("No new name was given.");
                }
                if before.contains(&name) && sheet.str("Name")? != name {
                    bail!("'{book}' already has a sheet called '{name}'.");
                }
                sheet.put("Name", Var::Str(name))?;
            }
            "delete" => {
                let sheet = worksheet(&wb, &s(r, "sheet"))?;
                // Refused here rather than left to Excel, which says so in a dialog - with alerts off, the call
                // would simply do nothing and report success.
                if sheets.count()? <= 1 {
                    bail!("'{}' is the only sheet in {book}; a workbook must keep one.", sheet.str("Name")?);
                }
                without_alerts(&app, || sheet.call("Delete", &[]).map(|_| ()))?;
            }
            "copy" => {
                let sheet = worksheet(&wb, &s(r, "sheet"))?;
                let name = s(r, "newName");
                if !name.is_empty() && before.contains(&name) {
                    bail!("'{book}' already has a sheet called '{name}'.");
                }
                let last = sheets.item(sheets.count()?)?;
                sheet.call("Copy", &[Var::Missing, Var::Obj(last)])?;
                // The copy is the active sheet afterwards; Copy returns no handle to rename instead.
                if !name.is_empty() {
                    wb.obj("ActiveSheet")?.put("Name", Var::Str(name))?;
                }
            }
            "move" => {
                let sheet = worksheet(&wb, &s(r, "sheet"))?;
                if !present(r, "position") {
                    bail!("No position was given to move it to.");
                }
                let index = clamp(&sheets)?;
                if index == 1 {
                    sheet.call("Move", &[Var::Obj(sheets.item(1)?)])?;
                } else {
                    sheet.call("Move", &[Var::Missing, Var::Obj(sheets.item(index)?)])?;
                }
            }
            other => bail!("Unknown sheet action '{other}'. Use list, add, rename, delete, copy or move."),
        }
        Ok(json!({ "workbook": book, "action": action, "before": before, "sheets": sheet_names(&wb)?, "saved": wb.flag("Saved")? }))
    }

    // ─── Excel: reading and writing cells ───────────────────────────────────

    /// Reads a range in two COM calls rather than four per cell. Measured: 400 cells took 2.2 seconds cell by
    /// cell against 7ms as two array properties - 315 times faster. `Text` has no array form, so exact
    /// formatted text is fetched per cell only for a small range and derived beyond it, and the result says
    /// which happened.
    fn excel_read_range(&mut self, r: &Value) -> R<Value> {
        let Found { workbook: wb, .. } = self.workbook(r)?;
        let sheet = worksheet(&wb, &s(r, "sheet"))?;
        let range = sheet.obj_with("Range", &[Var::Str(s(r, "range"))])?;
        let limit = 5000;
        let count = range.count()?;
        if count > limit {
            bail!("That range holds {count} cells; ask for at most {limit} at a time.");
        }
        let with_text = count <= 200;
        let first_row = range.int("Row")?;
        let first_col = range.int("Column")?;
        let rows = range.obj("Rows")?.count()?;
        let cols = range.obj("Columns")?.count()?;
        let values = range.get("Value2")?;
        let formulas = range.get("Formula")?;
        let cells_obj = sheet.obj("Cells")?;
        let mut cells = Vec::new();
        for ri in 0..rows {
            for ci in 0..cols {
                let value = at(&values, ri, ci);
                let formula = at(&formulas, ri, ci);
                let converted = cell_json(&value);
                let mut entry = Map::new();
                entry.insert("address".into(), json!(cell_address(first_row + ri, first_col + ci)));
                entry.insert("value".into(), converted.clone());
                if let Var::Str(f) = &formula {
                    if f.starts_with('=') {
                        entry.insert("formula".into(), json!(f));
                    }
                }
                let text = if with_text {
                    cells_obj.obj_with("Item", &[Var::Int(first_row + ri), Var::Int(first_col + ci)])?.str("Text")?
                } else {
                    // Derived: the value as a string. Formatting is lost, and the caller is told.
                    cell_text(&value)
                };
                entry.insert("text".into(), json!(text));
                cells.push(Value::Object(entry));
            }
        }
        Ok(json!({ "sheet": sheet.str("Name")?, "workbook": wb.str("Name")?, "cells": cells, "exactText": with_text }))
    }

    /// Writes a block in one assignment (reading or writing cell by cell measured 315x slower). `.Formula`, so
    /// a string beginning with = becomes a real formula; what was there is read *before* the write and
    /// returned, so the result tells the truth about what was overwritten.
    fn excel_write_range(&mut self, r: &Value) -> R<Value> {
        let Found { workbook: wb, .. } = self.workbook(r)?;
        let sheet = worksheet(&wb, &s(r, "sheet"))?;
        let rows: Vec<Vec<Value>> = list(r, "values").into_iter().map(|row| match row {
            Value::Array(a) => a,
            other => vec![other],
        }).collect();
        let row_count = rows.len() as i64;
        if row_count == 0 {
            bail!("No values were given to write.");
        }
        let col_count = rows[0].len() as i64;
        if col_count == 0 {
            bail!("The first row is empty, so there is nothing to write.");
        }
        let limit = 5000;
        if row_count * col_count > limit {
            bail!("That is {} cells; write at most {limit} at a time.", row_count * col_count);
        }
        // A ragged block would silently write nulls into the short rows, so it is refused instead.
        for (i, row) in rows.iter().enumerate() {
            if row.len() as i64 != col_count {
                bail!("Row {} has {} value(s) but the first row has {col_count}; every row must be the same width.", i + 1, row.len());
            }
        }
        let target = sheet.obj_with("Range", &[Var::Str(s(r, "cell"))])?.obj_with("Resize", &[Var::Int(row_count), Var::Int(col_count)])?;
        let top = target.int("Row")?;
        let left = target.int("Column")?;

        // What is being replaced, captured before anything is written.
        let existing = target.get("Formula")?;
        let mut before = Vec::new();
        for ri in 0..row_count {
            for ci in 0..col_count {
                let was = at(&existing, ri, ci).text();
                if !was.is_empty() {
                    before.push(json!({ "address": cell_address(top + ri, left + ci), "was": was }));
                }
            }
        }
        let block = Var::Grid(rows.iter().map(|row| row.iter().map(json_var).collect()).collect());
        target.put("Formula", block)?;

        // Read back what Excel made of it: a formula that lands as #N/A or #REF! would otherwise sit unnoticed.
        let computed = target.get("Value2")?;
        let mut after = Vec::new();
        for ri in 0..row_count {
            for ci in 0..col_count {
                after.push(json!({ "address": cell_address(top + ri, left + ci), "value": cell_json(&at(&computed, ri, ci)) }));
            }
        }
        Ok(json!({
            "workbook": wb.str("Name")?,
            "sheet": sheet.str("Name")?,
            "range": target.address()?,
            "written": row_count * col_count,
            "overwritten": before,
            "cells": after,
        }))
    }

    // ─── Excel: tracing a cell ──────────────────────────────────────────────

    /// Walks back from a cell to what feeds it. `Precedents.Areas`, never cells: `=SUM(A1:A2000)` is 2000
    /// precedent cells - measured at 9.3 seconds merely to list them - and one area. A single-cell precedent is
    /// followed (that is the chain an investigation walks); a range is described in one bulk read. Cross-sheet
    /// references, which Precedents does not report, are read out of the formula text too.
    fn excel_trace(&mut self, r: &Value) -> R<Value> {
        let Found { workbook: wb, .. } = self.workbook(r)?;
        let sheet = worksheet(&wb, &s(r, "sheet"))?;
        let max_depth = if truthy(r, "depth") { int(r, "depth").unwrap_or(3).min(6) } else { 3 };
        let mut trace = Trace { workbook: wb.clone(), max_depth, limit: 60, seen: HashSet::new(), nodes: Vec::new(), truncated: false };
        let start_cell = s(r, "cell");
        trace.walk(&sheet, &start_cell, 0);
        Ok(json!({
            "workbook": wb.str("Name")?,
            "start": format!("{}!{}", sheet.str("Name")?, start_cell),
            "nodes": trace.nodes,
            "truncated": trace.truncated,
        }))
    }

    // ─── Excel: macros ──────────────────────────────────────────────────────

    fn excel_list_macros(&mut self, r: &Value) -> R<Value> {
        let Found { workbook: wb, .. } = self.workbook(r)?;
        let project = vb_project(&wb)?;
        let mut modules = Vec::new();
        for component in project.obj("VBComponents")?.each()? {
            let kind = match component.int("Type")? {
                1 => "module",
                2 => "class",
                3 => "form",
                100 => "document",
                _ => "other",
            };
            modules.push(json!({ "name": component.str("Name")?, "type": kind, "lines": component.obj("CodeModule")?.int("CountOfLines")? }));
        }
        Ok(json!({ "workbook": wb.str("Name")?, "modules": modules }))
    }

    fn excel_read_macro(&mut self, r: &Value) -> R<Value> {
        let Found { workbook: wb, .. } = self.workbook(r)?;
        let project = vb_project(&wb)?;
        let wanted = s(r, "module");
        for component in project.obj("VBComponents")?.each()? {
            if component.str("Name")? == wanted {
                let module = component.obj("CodeModule")?;
                let count = module.int("CountOfLines")?;
                let code = if count > 0 { module.str_with("Lines", &[Var::Int(1), Var::Int(count)])? } else { String::new() };
                return Ok(json!({ "workbook": wb.str("Name")?, "module": component.str("Name")?, "code": code }));
            }
        }
        bail!("No VBA module named '{wanted}' in {}.", wb.str("Name")?)
    }

    fn excel_write_macro(&mut self, r: &Value) -> R<Value> {
        let Found { workbook: wb, .. } = self.workbook(r)?;
        let project = vb_project(&wb)?;
        let wanted = s(r, "module");
        for component in project.obj("VBComponents")?.each()? {
            if component.str("Name")? == wanted {
                let module = component.obj("CodeModule")?;
                let before = module.int("CountOfLines")?;
                if before > 0 {
                    module.call("DeleteLines", &[Var::Int(1), Var::Int(before)])?;
                }
                let code = s(r, "code");
                if !code.is_empty() {
                    module.call("AddFromString", &[Var::Str(code)])?;
                }
                // Deliberately not saved. The user has this workbook open; writing their file out from
                // underneath them is a bigger act than editing a module, and they may want to run it first.
                return Ok(json!({ "workbook": wb.str("Name")?, "module": component.str("Name")?, "linesBefore": before, "linesAfter": module.int("CountOfLines")? }));
            }
        }
        bail!("No VBA module named '{wanted}' in {}. Create it in Excel first.", wb.str("Name")?)
    }

    /// Runs a macro and reports what it did, including how it failed. The before/after snapshot is part of
    /// running: asking separately would race the user. COM cannot drive the VBA debugger - no breakpoints, no
    /// stepping - so what it gets is the return value or the error VBA raised.
    fn excel_run_macro(&mut self, r: &Value) -> R<Value> {
        let Found { app, workbook: wb } = self.workbook(r)?;
        let book = wb.str("Name")?;
        let watch = if truthy(r, "watchSheet") && truthy(r, "watchRange") {
            Some(worksheet(&wb, &s(r, "watchSheet"))?.obj_with("Range", &[Var::Str(s(r, "watchRange"))])?)
        } else {
            None
        };
        let mut before = Vec::new();
        if let Some(range) = &watch {
            for cell in range.each()? {
                before.push(read_cell(&cell)?);
            }
        }
        // Qualified with the workbook, so a macro of the same name in another open book cannot be the one that
        // runs - a very hard mistake to notice afterwards.
        let qualified = format!("'{book}'!{}", s(r, "macro"));
        let arguments = if truthy(r, "arguments") { list(r, "arguments") } else { Vec::new() };
        let (failed, error, returned) = if arguments.len() > 3 {
            return Err("At most three arguments can be passed to a macro from here.".into());
        } else {
            let mut args = vec![Var::Str(qualified)];
            args.extend(arguments.iter().map(json_var));
            // Reported as a result, not raised: a macro that fails is the *answer* when the reason for running
            // it was to find out why it fails.
            match app.call("Run", &args) {
                Ok(v) => (false, Value::Null, if v.is_null() { Value::Null } else { json!(v.text()) }),
                Err(e) => (true, json!(e.text()), Value::Null),
            }
        };
        let mut after = Vec::new();
        if let Some(range) = &watch {
            for cell in range.each()? {
                after.push(read_cell(&cell)?);
            }
        }
        Ok(json!({ "workbook": book, "macro": s(r, "macro"), "failed": failed, "error": error, "returned": returned, "before": before, "after": after }))
    }

    // ─── Excel: calculating and evaluating ──────────────────────────────────

    /// Recalculation - what Shift+F9 (this sheet), F9 (everything open) and Ctrl+Alt+F9 (full) do by hand,
    /// through the Calculate methods, never keystrokes.
    fn excel_calculate(&mut self, r: &Value) -> R<Value> {
        let Found { app, workbook: wb } = self.workbook(r)?;
        let sheet = worksheet(&wb, &s(r, "sheet"))?;
        let range = if blank(&s(r, "range")) { None } else { Some(sheet.obj_with("Range", &[Var::Str(s(r, "range"))])?) };
        let mut scope = s(r, "scope");
        if blank(&scope) {
            scope = if range.is_some() { "range".into() } else { "sheet".into() };
        }
        match scope.as_str() {
            "range" => match &range {
                Some(range) => {
                    range.call("Calculate", &[])?;
                }
                None => bail!("Name the range to recalculate, e.g. B2:D40."),
            },
            "sheet" => {
                sheet.call("Calculate", &[])?;
            }
            "workbook" => {
                for ws in wb.obj("Worksheets")?.each()? {
                    ws.call("Calculate", &[])?;
                }
            }
            "all" => {
                if is_true(r, "rebuild") {
                    app.call("CalculateFullRebuild", &[])?;
                } else if is_true(r, "full") {
                    app.call("CalculateFull", &[])?;
                } else {
                    app.call("Calculate", &[])?;
                }
            }
            other => bail!("Unknown scope '{other}'. Use range, sheet, workbook or all."),
        }
        if is_true(r, "select") {
            sheet.call("Activate", &[])?;
            if let Some(range) = &range {
                range.call("Select", &[])?;
            }
        }
        // What the cells now show, for a small range - the reason anybody recalculates.
        let mut cells = Vec::new();
        if let Some(range) = &range {
            if range.count()? <= 100 {
                for cell in range.obj("Cells")?.each()? {
                    cells.push(json!({ "address": cell.address()?, "text": cell.str("Text")? }));
                }
            }
        }
        let mode = match app.int("Calculation")? {
            -4105 => "automatic",
            -4135 => "manual",
            2 => "automatic except tables",
            _ => "unknown",
        };
        Ok(json!({
            "workbook": wb.str("Name")?,
            "sheet": sheet.str("Name")?,
            "scope": scope,
            "range": match &range { Some(range) => json!(range.address()?), None => Value::Null },
            "mode": mode,
            "pending": app.int("CalculationState")? != 0,
            "cells": cells,
        }))
    }

    /// Evaluates an expression without writing it anywhere. The sheet is activated so relative references and
    /// sheet-scoped names resolve as in a cell there, and the user's selection is put back.
    fn excel_evaluate(&mut self, r: &Value) -> R<Value> {
        let Found { app, workbook: wb } = self.workbook(r)?;
        let sheet = worksheet(&wb, &s(r, "sheet"))?;
        let previous = app.maybe_obj("ActiveSheet").ok().flatten();
        let outcome = sheet.call("Activate", &[]).and_then(|_| app.call("Evaluate", &[Var::Str(s(r, "expression"))]));
        if let Some(previous) = previous {
            let _ = previous.call("Activate", &[]);
        }
        let (failed, error, value) = match outcome {
            Ok(v) => (false, Value::Null, if v.is_null() { Value::Null } else { json!(cell_text(&v)) }),
            Err(e) => (true, json!(e.text()), Value::Null),
        };
        Ok(json!({ "workbook": wb.str("Name")?, "sheet": sheet.str("Name")?, "expression": s(r, "expression"), "failed": failed, "error": error, "value": value }))
    }

    // ─── Excel: charts and pivot tables ─────────────────────────────────────

    fn excel_range_shape(&mut self, r: &Value) -> R<Value> {
        let Found { workbook: wb, .. } = self.workbook(r)?;
        let sheet = worksheet(&wb, &s(r, "sheet"))?;
        let range = data_range(&sheet, &s(r, "range"))?;
        let areas = range.obj("Areas")?;
        let mut columns = 0;
        for a in 1..=areas.count()? {
            columns += areas.item(a)?.obj("Columns")?.count()?;
        }
        Ok(json!({
            "workbook": wb.str("Name")?,
            "sheet": sheet.str("Name")?,
            "address": range.address()?,
            "rows": areas.item(1)?.obj("Rows")?.count()?,
            "columns": columns,
            "areas": areas.count()?,
            "headers": range_headers(&range)?,
            "sheets": sheet_names(&wb)?,
        }))
    }

    fn excel_chart(&mut self, r: &Value) -> R<Value> {
        let Found { app, workbook: wb } = self.workbook(r)?;
        let action = s(r, "action");
        let book = wb.str("Name")?;
        if action == "list" {
            let only = s(r, "sheet");
            let mut charts = Vec::new();
            for ws in wb.obj("Worksheets")?.each()? {
                if !blank(&only) && ws.str("Name")? != only {
                    continue;
                }
                let objects = ws.obj("ChartObjects")?;
                for i in 1..=objects.count()? {
                    charts.push(chart_summary(&objects.item(i)?, &ws)?);
                }
            }
            let chart_sheets: Vec<String> = wb.obj("Charts")?.each()?.iter().map(|c| c.str("Name").unwrap_or_default()).collect();
            return Ok(json!({ "workbook": book, "charts": charts, "chartSheets": chart_sheets }));
        }
        if action == "create" {
            return new_chart(&app, &wb, r);
        }
        let (object, sheet) = find_chart(&wb, &s(r, "name"))?;
        match action.as_str() {
            "update" => {
                let chart = object.obj("Chart")?;
                if !blank(&s(r, "type")) {
                    chart.put("ChartType", Var::Int(chart_type_code(&s(r, "type"))?))?;
                }
                if !blank(&s(r, "range")) {
                    let data_sheet = if blank(&s(r, "sheet")) { sheet.clone() } else { worksheet(&wb, &s(r, "sheet"))? };
                    set_chart_source(&chart, &data_range(&data_sheet, &s(r, "range"))?, &s(r, "seriesIn"))?;
                }
                if present(r, "width") {
                    object.put("Width", Var::Num(num(r, "width").unwrap_or(480.0)))?;
                }
                if present(r, "height") {
                    object.put("Height", Var::Num(num(r, "height").unwrap_or(288.0)))?;
                }
                if !blank(&s(r, "at")) {
                    let cell = sheet.obj_with("Range", &[Var::Str(s(r, "at"))])?.obj("Cells")?.obj_with("Item", &[Var::Int(1), Var::Int(1)])?;
                    object.put("Left", Var::Num(cell.num("Left")?))?;
                    object.put("Top", Var::Num(cell.num("Top")?))?;
                }
                if !blank(&s(r, "newName")) {
                    object.put("Name", Var::Str(s(r, "newName")))?;
                }
                let notes = set_chart_options(&chart, r)?;
                Ok(json!({ "workbook": book, "chart": chart_summary(&object, &sheet)?, "notes": notes, "saved": wb.flag("Saved")? }))
            }
            "delete" => {
                let summary = chart_summary(&object, &sheet)?;
                object.call("Delete", &[])?;
                Ok(json!({ "workbook": book, "deleted": summary, "saved": wb.flag("Saved")? }))
            }
            "picture" => {
                // A temporary PNG the host reads and removes, so the model can see what it drew.
                let file = temp_file("light-code-chart-", ".png");
                object.obj("Chart")?.call("Export", &[Var::Str(file.clone()), Var::Str("PNG".into())])?;
                if !Path::new(&file).exists() {
                    bail!("Excel could not export '{}' as a picture.", object.str("Name")?);
                }
                Ok(json!({ "workbook": book, "file": file, "chart": chart_summary(&object, &sheet)? }))
            }
            other => bail!("Unknown chart action '{other}'. Use list, create, update, delete or picture."),
        }
    }

    fn excel_pivot(&mut self, r: &Value) -> R<Value> {
        let Found { app, workbook: wb } = self.workbook(r)?;
        let action = s(r, "action");
        let book = wb.str("Name")?;
        match action.as_str() {
            "list" => {
                let mut tables = Vec::new();
                for ws in wb.obj("Worksheets")?.each()? {
                    let found = ws.obj("PivotTables")?;
                    for i in 1..=found.count()? {
                        tables.push(pivot_summary(&found.item(i)?, &ws)?);
                    }
                }
                Ok(json!({ "workbook": book, "pivots": tables }))
            }
            "create" => new_pivot(&app, &wb, r),
            "refresh" => {
                let mut refreshed = Vec::new();
                if blank(&s(r, "name")) {
                    for ws in wb.obj("Worksheets")?.each()? {
                        let found = ws.obj("PivotTables")?;
                        for i in 1..=found.count()? {
                            let table = found.item(i)?;
                            table.call("RefreshTable", &[])?;
                            refreshed.push(format!("{}!{}", ws.str("Name")?, table.str("Name")?));
                        }
                    }
                } else {
                    let (table, sheet) = find_pivot(&wb, &s(r, "name"))?;
                    table.call("RefreshTable", &[])?;
                    refreshed.push(format!("{}!{}", sheet.str("Name")?, table.str("Name")?));
                }
                Ok(json!({ "workbook": book, "refreshed": refreshed, "saved": wb.flag("Saved")? }))
            }
            "read" => {
                let (table, sheet) = find_pivot(&wb, &s(r, "name"))?;
                Ok(json!({ "workbook": book, "pivot": pivot_summary(&table, &sheet)?, "preview": range_text(&table.obj("TableRange1")?, 200, 30)? }))
            }
            "delete" => {
                let (table, sheet) = find_pivot(&wb, &s(r, "name"))?;
                let summary = pivot_summary(&table, &sheet)?;
                // Clearing the whole table range is how Excel's object model removes a pivot table.
                table.obj("TableRange2")?.call("Clear", &[])?;
                Ok(json!({ "workbook": book, "deleted": summary, "saved": wb.flag("Saved")? }))
            }
            other => bail!("Unknown pivot table action '{other}'. Use list, create, read, refresh or delete."),
        }
    }

    // ─── Outlook ────────────────────────────────────────────────────────────

    fn outlook_namespace(&mut self) -> R<Disp> {
        let app = self.office_app(OUTLOOK)?;
        app.obj_with("GetNamespace", &[Var::Str("MAPI".into())])
    }

    /// Lists mail folders, cheaply enough to finish on a corporate mailbox. `Items.Count` is a server round
    /// trip per folder on Exchange online, so it is read only when asked; `UnReadItemCount` is stored on the
    /// folder. Bounded by depth, by a ceiling, and by the budget the host gives - breadth-first, so what comes
    /// back is every mailbox's top levels. Public Folders only when asked: thousands of round trips.
    fn outlook_folders(&mut self, r: &Value) -> R<Value> {
        let ns = self.outlook_namespace()?;
        let max_depth = if truthy(r, "depth") { int(r, "depth").unwrap_or(6).min(8) } else { 6 };
        let with_counts = truthy(r, "counts");
        let limit = 400usize;
        let deadline = if truthy(r, "budgetMs") { num(r, "budgetMs").map(|ms| Instant::now() + Duration::from_millis(ms.max(0.0) as u64)) } else { None };
        let public_folders = truthy(r, "publicFolders");

        let mut found = Vec::new();
        let mut queue: std::collections::VecDeque<(Disp, String, i64)> = std::collections::VecDeque::new();
        let mut skipped = Vec::new();
        let mut incomplete = false;
        for store in ns.obj("Folders")?.each()? {
            let name = store.str("Name").unwrap_or_default();
            let mut public = store.obj("Store").and_then(|st| st.int("ExchangeStoreType")).map(|t| t == 2).unwrap_or(false);
            if !public && name.starts_with("Public Folders") {
                public = true;
            }
            if public && !public_folders {
                skipped.push(name);
                continue;
            }
            queue.push_back((store, name, 0));
        }
        while let Some((folder, path, depth)) = queue.pop_front() {
            if found.len() >= limit {
                break;
            }
            if deadline.map(|d| Instant::now() > d).unwrap_or(false) {
                incomplete = true;
                break;
            }
            let mut entry = Map::new();
            entry.insert("name".into(), json!(folder.str("Name").unwrap_or_default()));
            entry.insert("path".into(), json!(path));
            entry.insert("depth".into(), json!(depth));
            entry.insert("unread".into(), folder.int("UnReadItemCount").map(|n| json!(n)).unwrap_or(Value::Null));
            if with_counts {
                entry.insert("items".into(), folder.obj("Items").and_then(|i| i.count()).map(|n| json!(n)).unwrap_or(Value::Null));
            }
            found.push(Value::Object(entry));
            if depth >= max_depth {
                continue;
            }
            // One folder that cannot be opened (a mailbox shared with no rights) must not cost the rest.
            if let Ok(children) = folder.obj("Folders").and_then(|f| f.each()) {
                for child in children {
                    let child_path = format!("{path}\\{}", child.str("Name").unwrap_or_default());
                    queue.push_back((child, child_path, depth + 1));
                }
            }
        }
        let truncated = found.len() >= limit;
        Ok(json!({ "folders": found, "depth": max_depth, "truncated": truncated, "incomplete": incomplete, "skipped": skipped }))
    }

    /// Checks one folder path without indexing anything, for the settings box. Suggestions are the point:
    /// told that `Inbox\Alert` does not exist but `Inbox\Alerts` does, somebody is finished.
    fn outlook_validate_folder(&mut self, r: &Value) -> R<Value> {
        let ns = self.outlook_namespace()?;
        let path = s(r, "path");
        match resolve_folder(&ns, &path) {
            Ok(resolved) => {
                // Only for the single folder being checked: Items.Count is a server round trip on Exchange.
                let count = resolved.folder.obj("Items").and_then(|i| i.count()).ok();
                Ok(json!({ "ok": true, "canonical": resolved.canonical, "how": resolved.how, "items": count }))
            }
            Err(e) => {
                let parts = split_folder_path(&path, false);
                let wanted = parts.last().cloned().unwrap_or_default();
                let mut suggestions: Vec<String> = Vec::new();
                if !wanted.is_empty() {
                    let lower = wanted.to_lowercase();
                    'stores: for store in ns.obj("Folders")?.each()? {
                        for candidate in folder_candidates(&store, 0) {
                            let name = candidate.str("Name").unwrap_or_default();
                            let n = name.to_lowercase();
                            if n == lower || n.contains(&lower) || lower.contains(&n) {
                                let canonical = canonical_folder_path(&candidate);
                                if !suggestions.contains(&canonical) {
                                    suggestions.push(canonical);
                                }
                                if suggestions.len() >= 6 {
                                    break 'stores;
                                }
                            }
                        }
                    }
                }
                Ok(json!({ "ok": false, "error": e.text(), "suggestions": suggestions }))
            }
        }
    }

    /// Collects messages for the index. It runs unattended, so the date filter is pushed into Outlook with
    /// DASL (locale-independent, where Jet parses dates with the machine's short-date pattern), sorted
    /// *after* restricting (Restrict does not carry a sort, which once hid the newest mail), each folder gets
    /// a share of the batch and of the time budget, and only a preview of the body travels.
    fn outlook_harvest(&mut self, r: &Value) -> R<Value> {
        let ns = self.outlook_namespace()?;
        let limit = if truthy(r, "limit") { int(r, "limit").unwrap_or(500).min(2000) } else { 500 } as usize;
        let preview_chars = if truthy(r, "previewChars") { int(r, "previewChars").unwrap_or(400).min(2000) } else { 400 } as usize;
        let deadline = if truthy(r, "budgetMs") { num(r, "budgetMs").map(|ms| Instant::now() + Duration::from_millis(ms.max(0.0) as u64)) } else { None };
        let folders = list(r, "folders");
        let folder_count = folders.len().max(1);
        let share = ((limit as f64 / folder_count as f64).ceil() as usize).max(50);

        let mut harvested: Vec<Value> = Vec::new();
        let mut truncated = false;
        let mut incomplete: Vec<String> = Vec::new();
        let mut skipped: Vec<String> = Vec::new();
        let mut folders_left = folder_count;
        for request in &folders {
            let path = s(request, "path");
            if harvested.len() >= limit {
                truncated = true;
                break;
            }
            let folder_deadline = match deadline {
                None => None,
                Some(d) => {
                    let now = Instant::now();
                    if now >= d {
                        truncated = true;
                        push_unique(&mut incomplete, &path);
                        folders_left = folders_left.saturating_sub(1);
                        continue;
                    }
                    Some(now + (d - now) / folders_left.max(1) as u32)
                }
            };
            folders_left = folders_left.saturating_sub(1);
            let folder_budget = share.min(limit - harvested.len());
            let mut from_this = 0usize;

            // Renamed, removed, or a path that does not resolve: skipped rather than failing the run - but
            // recorded, so it is visible.
            let folder = match outlook_folder(&ns, &path) {
                Ok(f) => f,
                Err(_) => {
                    push_unique(&mut skipped, &path);
                    continue;
                }
            };
            let mut items = folder.obj("Items")?;
            // Two bounds, two directions: sinceMs keeps up, beforeMs catches up on history.
            let mut clauses = Vec::new();
            if truthy(request, "sinceMs") {
                if let Some(parts) = int(request, "sinceMs").and_then(unix_ms_to_local) {
                    clauses.push(format!("urn:schemas:httpmail:datereceived >= '{}'", dasl_time(parts)));
                }
            }
            if truthy(request, "beforeMs") {
                if let Some(parts) = int(request, "beforeMs").and_then(unix_ms_to_local) {
                    clauses.push(format!("urn:schemas:httpmail:datereceived < '{}'", dasl_time(parts)));
                }
            }
            if !clauses.is_empty() {
                // An unparseable restriction is worse than none: fall back to the whole collection.
                if let Ok(narrowed) = items.obj_with("Restrict", &[Var::Str(format!("@SQL={}", clauses.join(" AND ")))]) {
                    items = narrowed;
                }
            }
            let _ = items.call("Sort", &[Var::Str("[ReceivedTime]".into()), bool_var(true)]);

            for_each_item(&items, |item| {
                if harvested.len() >= limit || from_this >= folder_budget {
                    truncated = true;
                    return false;
                }
                if folder_deadline.map(|d| Instant::now() >= d).unwrap_or(false) {
                    truncated = true;
                    push_unique(&mut incomplete, &path);
                    return false;
                }
                // Mail folders hold other things too; 43 is olMail.
                if item.int("Class").ok() != Some(43) {
                    return true;
                }
                let Ok(Var::Date(received)) = item.get("ReceivedTime") else { return true };
                let Ok(entry_id) = item.str("EntryID") else { return true };
                if entry_id.trim().is_empty() {
                    return true;
                }
                let subject = item.str("Subject").unwrap_or_default();
                let mut sender = item.str("SenderName").unwrap_or_default();
                if let Ok(address) = item.str("SenderEmailAddress") {
                    if !address.is_empty() {
                        sender = format!("{sender} <{address}>").trim().to_string();
                    }
                }
                let preview = item.str("Body").map(|b| first_chars(&b, preview_chars)).unwrap_or_default();
                let (y, mo, d, h, mi, sec) = com::ole_date_parts(received);
                harvested.push(json!({
                    "id": entry_id,
                    "subject": subject,
                    "sender": sender,
                    "receivedAt": local_to_unix_ms(y, mo, d, h, mi, sec).unwrap_or(0),
                    "folder": path,
                    "preview": preview,
                }));
                from_this += 1;
                true
            })?;
        }
        Ok(json!({ "messages": harvested, "truncated": truncated, "skipped": skipped, "incomplete": incomplete }))
    }

    /// Composes a message and puts it on screen. It never sends one - there is no Send call in this routine, not
    /// behind a flag - and it does not file the draft either: closing the window offers to save it, which is the
    /// user's way out.
    fn outlook_create_draft(&mut self, r: &Value) -> R<Value> {
        let app = self.office_app(OUTLOOK)?;
        let (mail, composed) = compose_mail(&app, r)?;
        // Shown, not sent and not saved. Display(false) is non-modal: a modal call would hold the single
        // request pipe and time out every other Office tool behind it.
        mail.call("Display", &[bool_var(false)])?;
        Ok(json!({ "displayed": true, "subject": mail.str("Subject")?, "attached": composed.attached, "inline": composed.inline, "missing": composed.missing, "unresolved": composed.unresolved }))
    }

    /// Sends a message at once, for a scheduled run whose addresses the user approved (outlookSend.ts, which checks them).
    /// All or nothing: with a file missing or an address unresolved nothing is sent, and the item is simply let go.
    fn outlook_send(&mut self, r: &Value) -> R<Value> {
        let app = self.office_app(OUTLOOK)?;
        let (mail, c) = compose_mail(&app, r)?;
        let subject = mail.str("Subject")?;
        if !c.missing.is_empty() || !c.unresolved.is_empty() {
            return Ok(json!({ "sent": false, "subject": subject, "offline": false, "attached": c.attached, "inline": c.inline, "missing": c.missing, "unresolved": c.unresolved }));
        }
        if mail.obj("Recipients")?.int("Count")? < 1 {
            bail!("The message has no recipients.");
        }
        let offline = app.obj("Session").and_then(|ns| ns.get("Offline")).map(|v| v.truthy()).unwrap_or(false);
        if let Err(e) = mail.call("Send", &[]) {
            // Refused because Outlook was busy: it never started, so the usual retry may compose it afresh. Anything else
            // may have happened after it left, and a retry would send it twice - so the code is dropped and it ends here.
            if TRANSIENT.contains(&e.code().as_str()) {
                return Err(e);
            }
            bail!("Outlook reported a problem while sending, so it may have been sent or not ({}).", e.text());
        }
        Ok(json!({ "sent": true, "subject": subject, "offline": offline, "attached": c.attached, "inline": c.inline, "missing": [], "unresolved": [] }))
    }

    /// Shows one message in Outlook's own read window. Nothing is modified and nothing is sent.
    fn outlook_display(&mut self, r: &Value) -> R<Value> {
        let ns = self.outlook_namespace()?;
        let item = match ns.call("GetItemFromID", &[Var::Str(s(r, "id"))]) {
            Ok(Var::Obj(item)) => item,
            Ok(_) => bail!("That message could not be opened."),
            Err(_) => bail!("No message with that id is still in the mailbox. It may have been moved or deleted since it was indexed."),
        };
        let subject = item.str("Subject").unwrap_or_default();
        item.call("Display", &[])?;
        Ok(json!({ "subject": subject, "opened": true }))
    }

    /// Searching one folder. Everything is a DASL filter Outlook (or Exchange) applies - text included, since
    /// reading each body to look was a round trip per message and outran the timeout - then sorted, then a
    /// bounded scan, with the text checked again here as a second opinion.
    fn outlook_search(&mut self, r: &Value) -> R<Value> {
        let ns = self.outlook_namespace()?;
        let folder = outlook_folder(&ns, &s(r, "folder"))?;
        let mut items = folder.obj("Items")?;
        let limit = if truthy(r, "limit") { int(r, "limit").unwrap_or(25).min(100) } else { 25 } as usize;
        let quote = |t: &str| t.replace('\'', "''");
        let mut filters = Vec::new();
        if truthy(r, "from") {
            filters.push(format!("urn:schemas:httpmail:fromemail LIKE '%{}%'", quote(&s(r, "from"))));
        }
        if truthy(r, "subject") {
            filters.push(format!("urn:schemas:httpmail:subject LIKE '%{}%'", quote(&s(r, "subject"))));
        }
        // Relative to this machine's clock, which is the clock Outlook stamped the mail with.
        let cutoff = if truthy(r, "withinMinutes") {
            unix_ms_to_local(now_unix_ms() - (num(r, "withinMinutes").unwrap_or(0.0) * 60_000.0) as i64)
        } else if truthy(r, "since") {
            Some(parse_local_date(&s(r, "since"))?)
        } else {
            None
        };
        if let Some(c) = cutoff {
            filters.push(format!("urn:schemas:httpmail:datereceived >= '{}'", dasl_time(c)));
        }
        // The other end of the range, inclusive of the whole day named: before the next midnight.
        if truthy(r, "until") {
            let (y, mo, d, ..) = parse_local_date(&s(r, "until"))?;
            filters.push(format!("urn:schemas:httpmail:datereceived < '{}'", dasl_time(add_days((y, mo, d, 0, 0, 0), 1))));
        }
        let contains = s(r, "contains");
        if truthy(r, "contains") {
            let needle = quote(&contains);
            filters.push(format!("(urn:schemas:httpmail:subject LIKE '%{needle}%' OR urn:schemas:httpmail:textdescription LIKE '%{needle}%')"));
        }
        if !filters.is_empty() {
            items = items.obj_with("Restrict", &[Var::Str(format!("@SQL={}", filters.join(" AND ")))])?;
        }
        // Sorted after narrowing, so only what matched is ordered - not the whole folder.
        items.call("Sort", &[Var::Str("[ReceivedTime]".into()), bool_var(!is_true(r, "oldestFirst"))])?;

        let mut results = Vec::new();
        let mut index = 0usize;
        // Bounded, so a filter a store cannot apply ends with "looked at this many" rather than a timeout.
        let scan_limit = 2000usize;
        let mut stopped_early = false;
        let needle = contains.to_lowercase();
        for_each_item(&items, |item| {
            if results.len() >= limit {
                return false;
            }
            if index >= scan_limit {
                stopped_early = true;
                return false;
            }
            index += 1;
            // Non-mail items (meeting requests, tasks) have no SenderName and would fail; skipped.
            let entry = (|| -> R<Value> {
                let body = item.str("Body")?;
                let subject = item.str("Subject")?;
                if !needle.is_empty() && !body.to_lowercase().contains(&needle) && !subject.to_lowercase().contains(&needle) {
                    return Err("no match".into());
                }
                let received = match item.get("ReceivedTime")? {
                    Var::Date(d) => com::ole_date_text(d),
                    other => other.text(),
                };
                Ok(json!({
                    "entryId": item.str("EntryID")?,
                    "subject": subject,
                    "from": item.str("SenderName")?,
                    "received": received,
                    "unread": item.flag("UnRead")?,
                    "preview": first_chars(&body, 300),
                }))
            })();
            if let Ok(entry) = entry {
                results.push(entry);
            }
            true
        })?;
        Ok(json!({ "folder": folder.str("Name")?, "matches": results, "scanned": index, "stoppedEarly": stopped_early }))
    }

    /// One message in full, with the HTML body as well as the plain one - in work mail the formatting is
    /// often the message - and its attachments saved for reading when asked: files and attached emails only,
    /// not the pictures that are part of the body's layout, capped so one message cannot fill the disk.
    fn outlook_read(&mut self, r: &Value) -> R<Value> {
        let ns = self.outlook_namespace()?;
        let item = ns.obj_with("GetItemFromID", &[Var::Str(s(r, "entryId"))])?;
        let attachments_obj = item.obj("Attachments")?;
        let all = attachments_obj.each()?;
        let names: Vec<String> = all.iter().map(|a| a.str("FileName").unwrap_or_default()).collect();
        let mut saved = Vec::new();
        let save_dir = s(r, "saveDir");
        if !blank(&save_dir) {
            std::fs::create_dir_all(&save_dir).map_err(|e| Fail::Msg(format!("Could not make the folder '{save_dir}': {e}")))?;
            const MB: i64 = 1024 * 1024;
            let mut total = 0i64;
            for (i, attachment) in all.iter().enumerate() {
                let name = attachment.str("FileName").unwrap_or_default();
                let size = attachment.int("Size").unwrap_or(0);
                let kind = attachment.int("Type").unwrap_or(0);
                let is_inline = attachment
                    .obj("PropertyAccessor")
                    .and_then(|pa| pa.str_with("GetProperty", &[Var::Str("http://schemas.microsoft.com/mapi/proptag/0x3712001F".into())]))
                    .map(|cid| !cid.is_empty())
                    .unwrap_or(false);
                let lower = name.to_lowercase();
                let picture = [".png", ".jpg", ".jpeg", ".gif", ".bmp"].iter().any(|e| lower.ends_with(e));
                let mut entry = json!({ "name": name, "size": size, "path": Value::Null, "skipped": Value::Null });
                if kind != 1 && kind != 5 {
                    entry["skipped"] = json!("a link or embedded object, not a file");
                } else if is_inline && picture {
                    entry["skipped"] = json!("a picture inside the message body");
                } else if size > 25 * MB {
                    entry["skipped"] = json!("larger than 25 MB");
                } else if total + size > 60 * MB {
                    entry["skipped"] = json!("over the 60 MB limit for one message");
                } else {
                    let mut safe: String = name.chars().map(|c| if "\\/:*?\"<>|".contains(c) { '_' } else { c }).collect();
                    if kind == 5 && !safe.to_lowercase().ends_with(".msg") {
                        safe.push_str(".msg");
                    }
                    let target = Path::new(&save_dir).join(format!("{}-{safe}", i + 1)).to_string_lossy().to_string();
                    match attachment.call("SaveAsFile", &[Var::Str(target.clone())]) {
                        Ok(_) => {
                            entry["path"] = json!(target);
                            total += size;
                        }
                        Err(e) => entry["skipped"] = json!(format!("could not be saved: {}", e.text())),
                    }
                }
                saved.push(entry);
            }
        }
        let html = item.str("HTMLBody").ok();
        let received = match item.get("ReceivedTime")? {
            Var::Date(d) => com::ole_date_text(d),
            other => other.text(),
        };
        Ok(json!({
            "subject": item.str("Subject")?,
            "html": html,
            "from": item.str("SenderName")?,
            "fromAddress": item.str("SenderEmailAddress")?,
            "to": item.str("To")?,
            "cc": item.str("CC")?,
            "received": received,
            "body": item.str("Body")?,
            "attachments": names,
            "saved": saved,
        }))
    }
}

// ─── Excel helpers ───────────────────────────────────────────────────────────

/// Every running Excel, not just the one Windows nominates. Measured with two Excel windows open,
/// GetActiveObject reached one and the ROT held no documents (unsaved workbooks register nothing), so the
/// second workbook was invisible. Each top-level Excel window's workbook pane is asked for its object model
/// instead; the older routes stay as fallbacks.
fn excel_instances() -> Vec<Disp> {
    let mut instances = Vec::new();
    let mut seen = HashSet::new();
    for pane in com::excel_window_panes() {
        // A window mid-teardown, or one that will not hand over its object model, is skipped.
        if let Ok(app) = pane.obj("Application") {
            let key = app.get("Hwnd").map(|h| h.text()).unwrap_or_default();
            if seen.insert(key) {
                instances.push(app);
            }
        }
    }
    if instances.is_empty() {
        if let Ok(app) = com::active_object(EXCEL) {
            instances.push(app);
        }
    }
    if instances.is_empty() {
        if let Some(app) = excel_via_rot() {
            instances.push(app);
        }
    }
    instances
}

/// The open workbook's moniker in the Running Object Table, bound and its Application taken: Excel registers
/// its Application object only sometimes, its workbooks every time.
fn excel_via_rot() -> Option<Disp> {
    let entries = com::running_objects().ok()?;
    for (name, object) in entries {
        if !EXCEL_EXTENSIONS.contains(&extension(&name).as_str()) {
            continue;
        }
        let Some(document) = object else { continue };
        if let Ok(candidate) = document.obj("Application") {
            // Touching Workbooks proves it is Excel rather than something else that opened a .csv.
            if candidate.obj("Workbooks").and_then(|w| w.count()).is_ok() {
                return Some(candidate);
            }
        }
    }
    None
}

fn extension(name: &str) -> String {
    Path::new(name).extension().map(|e| format!(".{}", e.to_string_lossy().to_lowercase())).unwrap_or_default()
}

fn worksheet(wb: &Disp, name: &str) -> R<Disp> {
    if blank(name) {
        return wb.obj("ActiveSheet");
    }
    for sheet in wb.obj("Worksheets")?.each()? {
        if sheet.str("Name")? == name {
            return Ok(sheet);
        }
    }
    bail!("No sheet named '{name}' in {}.", wb.str("Name")?)
}

fn find_sheet(wb: &Disp, name: &str) -> R<Option<Disp>> {
    for sheet in wb.obj("Worksheets")?.each()? {
        if sheet.str("Name")? == name {
            return Ok(Some(sheet));
        }
    }
    Ok(None)
}

fn sheet_names(wb: &Disp) -> R<Vec<String>> {
    wb.obj("Worksheets")?.each()?.iter().map(|sh| sh.str("Name")).collect()
}

/// The value at a row and column of a block, or the block itself when it is one cell (Excel hands back a
/// scalar then, not an array).
fn at(block: &Var, row: i64, col: i64) -> Var {
    match block {
        Var::Grid(rows) => rows.get(row as usize).and_then(|r| r.get(col as usize)).cloned().unwrap_or(Var::Empty),
        other if row == 0 && col == 0 => other.clone(),
        _ => Var::Empty,
    }
}

/// A1-style address from 1-based row and column, computed rather than asked of each cell.
fn cell_address(row: i64, column: i64) -> String {
    let mut letters = Vec::new();
    let mut n = column;
    while n > 0 {
        let remainder = ((n - 1) % 26) as u8;
        letters.insert(0, (b'A' + remainder) as char);
        n = (n - 1) / 26;
    }
    format!("{}{row}", letters.into_iter().collect::<String>())
}

/// A cell as the model should see it: what it displays, what it holds, and what computes it.
fn read_cell(cell: &Disp) -> R<Value> {
    let formula = cell.get("Formula")?;
    let mut entry = Map::new();
    entry.insert("address".into(), json!(cell.address()?));
    // A cell holding an error throws on Value2 in some builds; its text still carries the answer.
    entry.insert("value".into(), cell.get("Value2").map(|v| cell_json(&v)).unwrap_or(Value::Null));
    entry.insert("text".into(), json!(cell.str("Text")?));
    if let Var::Str(f) = &formula {
        if f.starts_with('=') {
            entry.insert("formula".into(), json!(f));
        }
    }
    Ok(Value::Object(entry))
}

/// The file format for a path's extension, named rather than inferred: SaveAs with no format writes
/// whatever the workbook currently is, so `report.csv` would be an xlsx called report.csv.
fn excel_format(path: &str) -> R<Var> {
    let code = match extension(path).as_str() {
        ".xlsx" => 51,  // xlOpenXMLWorkbook
        ".xlsm" => 52,  // xlOpenXMLWorkbookMacroEnabled
        ".xlsb" => 50,  // xlExcel12
        ".xls" => 56,   // xlExcel8
        ".csv" => 6,    // xlCSV
        ".txt" => -4158, // xlCurrentPlatformText
        other => bail!("Cannot save as '{other}'. Use .xlsx, .xlsm, .xlsb, .xls, .csv or .txt."),
    };
    Ok(Var::Int(code))
}

fn check_folder(path: &str) -> R<()> {
    if let Some(folder) = Path::new(path).parent() {
        let text = folder.to_string_lossy();
        if !text.trim().is_empty() && !folder.exists() {
            bail!("The folder '{text}' does not exist.");
        }
    }
    Ok(())
}

/// Runs something with Excel's own prompts suppressed, and always puts them back. Every dialog here has
/// nobody to answer it - left on, the call does not fail, it *hangs* until the timeout - and leaving alerts
/// off would disarm the confirmations the user gets in Excel afterwards.
fn without_alerts<T>(app: &Disp, action: impl FnOnce() -> R<T>) -> R<T> {
    let previous = app.get("DisplayAlerts")?;
    app.put("DisplayAlerts", Var::Bool(false))?;
    let result = action();
    let _ = app.put("DisplayAlerts", previous);
    result
}

/// Reaching the VBA project, or explaining why not. With the Trust Center setting off, VBProject does not
/// throw in Excel 16 - it returns null - so a missing object is the check that does the work.
fn vb_project(wb: &Disp) -> R<Disp> {
    match wb.get("VBProject") {
        Ok(Var::Obj(project)) => Ok(project),
        _ => Err(Fail::Msg(
            "Excel is not allowing access to the VBA project. Turn on File > Options > Trust Center > Trust Center Settings > Macro Settings > \"Trust access to the VBA project object model\", then try again.".into(),
        )),
    }
}

/// A walk back from one cell: see `Worker::excel_trace`.
struct Trace {
    workbook: Disp,
    max_depth: i64,
    limit: usize,
    seen: HashSet<String>,
    nodes: Vec<Value>,
    truncated: bool,
}

impl Trace {
    fn walk(&mut self, sheet: &Disp, address: &str, depth: i64) {
        let Ok(sheet_name) = sheet.str("Name") else { return };
        let key = format!("{sheet_name}!{address}");
        if self.seen.contains(&key) || depth > self.max_depth {
            return;
        }
        if self.nodes.len() >= self.limit {
            self.truncated = true;
            return;
        }
        self.seen.insert(key);
        let Ok(cell) = sheet.obj_with("Range", &[Var::Str(address.to_string())]) else { return };
        let Ok(Value::Object(mut node)) = read_cell(&cell) else { return };
        node.insert("sheet".into(), json!(sheet_name));
        node.insert("depth".into(), json!(depth));

        let mut feeders: Vec<String> = Vec::new();
        let mut follow: Vec<(String, String)> = Vec::new();
        let mut summaries: Vec<Value> = Vec::new();
        let formula = node.get("formula").and_then(Value::as_str).map(str::to_string);
        if let (Some(formula), true) = (&formula, depth < self.max_depth) {
            // Areas, never cells: one call per block. No precedents on this sheet raises rather than
            // returning an empty range.
            if let Ok(areas) = cell.obj("Precedents").and_then(|p| p.obj("Areas")).and_then(|a| a.each()) {
                for area in areas {
                    let (Ok(area_sheet), Ok(area_address), Ok(count)) = (area.obj("Parent").and_then(|p| p.str("Name")), area.address(), area.count()) else { continue };
                    feeders.push(format!("{area_sheet}!{area_address}"));
                    if count == 1 {
                        follow.push((area_sheet, area_address));
                    } else {
                        summaries.push(area_summary(&area, count, &area_sheet, &area_address, depth + 1));
                    }
                }
            }
            // Cross-sheet references, which Precedents does not report - ranges as well as cells, or
            // `=SUM(Data!A1:A500)` would feed on nothing at all.
            let pattern = regex::Regex::new(r"(?:'([^']+)'|([A-Za-z0-9_]+))!(\$?[A-Z]{1,3}\$?[0-9]{1,7}(?::\$?[A-Z]{1,3}\$?[0-9]{1,7})?)").expect("valid pattern");
            for m in pattern.captures_iter(formula) {
                let name = m.get(1).or_else(|| m.get(2)).map(|g| g.as_str().to_string()).unwrap_or_default();
                let reference = m.get(3).map(|g| g.as_str().replace('$', "")).unwrap_or_default();
                feeders.push(format!("{name}!{reference}"));
                // A closed workbook or a deleted sheet is still named among the feeders: "it points at
                // something that is not there" is very often the answer.
                let Ok(ref_sheet) = worksheet(&self.workbook, &name) else { continue };
                let Ok(ref_range) = ref_sheet.obj_with("Range", &[Var::Str(reference.clone())]) else { continue };
                let Ok(count) = ref_range.count() else { continue };
                if count == 1 {
                    follow.push((name, reference));
                } else {
                    summaries.push(area_summary(&ref_range, count, &name, &reference, depth + 1));
                }
            }
        }
        let mut unique = Vec::new();
        for f in feeders {
            if !unique.contains(&f) {
                unique.push(f);
            }
        }
        node.insert("feeds".into(), json!(unique));
        self.nodes.push(Value::Object(node));
        for summary in summaries {
            let summary_key = format!("{}!{}", summary["sheet"].as_str().unwrap_or(""), summary["address"].as_str().unwrap_or(""));
            if self.seen.insert(summary_key) {
                self.nodes.push(summary);
            }
        }
        for (next_sheet, next_address) in follow {
            if let Ok(next) = worksheet(&self.workbook, &next_sheet) {
                self.walk(&next, &next_address, depth + 1);
            }
        }
    }
}

/// Describes a block of cells in one bulk read: not its two thousand values but whether something in it is
/// wrong, and *which cell* - "A57 is #DIV/0!" ends the investigation. Positions come from the block's
/// origin plus the offset, never from asking each cell.
fn area_summary(area: &Disp, count: i64, sheet: &str, address: &str, depth: i64) -> Value {
    let (mut numbers, mut errors, mut blanks, mut texts) = (0, 0, 0, 0);
    let (mut min, mut max): (Option<f64>, Option<f64>) = (None, None);
    let mut error_cells = Vec::new();
    let first_row = area.int("Row").unwrap_or(1);
    let first_col = area.int("Column").unwrap_or(1);
    if let Ok(values) = area.get("Value2") {
        let rows: Vec<Vec<Var>> = match values {
            Var::Grid(rows) => rows,
            single => vec![vec![single]],
        };
        for (ri, row) in rows.iter().enumerate() {
            for (ci, raw) in row.iter().enumerate() {
                if raw.is_null() {
                    blanks += 1;
                    continue;
                }
                let value = cell_json(raw);
                match &value {
                    Value::String(t) if t.starts_with('#') => {
                        errors += 1;
                        if error_cells.len() < 10 {
                            error_cells.push(format!("{} is {t}", cell_address(first_row + ri as i64, first_col + ci as i64)));
                        }
                    }
                    Value::String(_) | Value::Bool(_) => texts += 1,
                    _ => {
                        if let Some(n) = raw.num() {
                            numbers += 1;
                            min = Some(min.map_or(n, |m: f64| m.min(n)));
                            max = Some(max.map_or(n, |m: f64| m.max(n)));
                        }
                    }
                }
            }
        }
    }
    let mut summary = json!({
        "address": address, "sheet": sheet, "depth": depth, "kind": "range", "cells": count,
        "numbers": numbers, "errors": errors, "blanks": blanks, "texts": texts, "feeds": [],
    });
    if let (Some(lo), Some(hi)) = (min, max) {
        summary["min"] = json!(lo);
        summary["max"] = json!(hi);
    }
    if !error_cells.is_empty() {
        summary["errorCells"] = json!(error_cells);
    }
    summary
}

// ─── Charts and pivot tables ─────────────────────────────────────────────────
//
// Names cross the boundary, never numbers: the tool offers chart types and summary functions by name and
// they are mapped to Excel's constants here, because a number from the model is a constant nobody can read
// in the approval prompt. Nothing here saves, and a failed create removes what it made, so the whole-request
// retry cannot leave two.

/// XlChartType by name.
const CHART_TYPES: &[(&str, i64)] = &[
    ("column", 51), ("stackedColumn", 52), ("stackedColumn100", 53),
    ("bar", 57), ("stackedBar", 58), ("stackedBar100", 59),
    ("line", 4), ("lineMarkers", 65), ("stackedLine", 63),
    ("pie", 5), ("doughnut", -4120),
    ("area", 1), ("stackedArea", 76),
    ("scatter", -4169), ("scatterLines", 74), ("scatterSmooth", 72),
    ("bubble", 15), ("radar", -4151), ("radarFilled", 82),
    ("histogram", 118), ("pareto", 122), ("waterfall", 119), ("treemap", 117),
    ("sunburst", 120), ("boxWhisker", 121), ("funnel", 123),
];

/// Summary functions (XlConsolidationFunction) by name.
const PIVOT_FUNCTIONS: &[(&str, i64)] = &[
    ("sum", -4157), ("count", -4112), ("average", -4106), ("max", -4136), ("min", -4139),
    ("product", -4149), ("countNumbers", -4113), ("stdDev", -4155), ("var", -4164),
];

/// "Show values as" (XlPivotFieldCalculation) by name.
const PIVOT_SHOW_AS: &[(&str, i64)] = &[("normal", -4143), ("percentOfTotal", 8), ("percentOfRow", 6), ("percentOfColumn", 7)];

fn names_of(table: &[(&str, i64)]) -> String {
    let mut names: Vec<&str> = table.iter().map(|(n, _)| *n).collect();
    names.sort_by_key(|n| n.to_lowercase());
    names.join(", ")
}

fn chart_type_code(name: &str) -> R<i64> {
    match CHART_TYPES.iter().find(|(n, _)| *n == name) {
        Some((_, code)) => Ok(*code),
        None => bail!("Unknown chart type '{name}'. Use one of: {}.", names_of(CHART_TYPES)),
    }
}

fn chart_type_name(code: i64) -> String {
    if let Some((name, _)) = CHART_TYPES.iter().find(|(_, c)| *c == code) {
        return name.to_string();
    }
    // xlCombination: a chart whose series were given different types.
    if code == -4111 {
        return "combo".into();
    }
    format!("excel type {code}")
}

/// The block a chart or pivot table is made from: a named range, else the block around the top-left of the
/// used range (CurrentRegion - UsedRange also counts cells formatted once and empty now, and a pivot table
/// over a trailing empty column refuses to be made). The approval preview asks this same function.
fn data_range(sheet: &Disp, address: &str) -> R<Disp> {
    if !blank(address) {
        return sheet.obj_with("Range", &[Var::Str(address.to_string())]).map_err(|_| {
            Fail::Msg(format!("'{address}' is not a range Excel recognises on the sheet '{}'. Give it as A1:D20, without the sheet name.", sheet.str("Name").unwrap_or_default()))
        });
    }
    let used = sheet.obj("UsedRange")?;
    let first = used.obj("Cells")?.obj_with("Item", &[Var::Int(1), Var::Int(1)])?;
    if used.obj("Rows")?.count()? == 1 && used.obj("Columns")?.count()? == 1 && blank(&first.str("Text")?) {
        bail!("The sheet '{}' has no data. Name the sheet that holds it, or the range.", sheet.str("Name")?);
    }
    first.obj("CurrentRegion")
}

/// The first row of each area, as displayed. Capped, because a range can be thousands wide.
fn range_headers(range: &Disp) -> R<Vec<String>> {
    let mut headers = Vec::new();
    let areas = range.obj("Areas")?;
    for a in 1..=areas.count()? {
        let area = areas.item(a)?;
        let cells = area.obj("Cells")?;
        let count = area.obj("Columns")?.count()?.min(200);
        for c in 1..=count {
            headers.push(cells.obj_with("Item", &[Var::Int(1), Var::Int(c)])?.str("Text")?);
        }
    }
    Ok(headers)
}

/// A new sheet at the end, named as asked, made unique and kept to Excel's 31 characters.
fn add_named_sheet(wb: &Disp, name: &str) -> R<Disp> {
    let base: String = name.chars().take(31).collect();
    let mut candidate = base.clone();
    let mut n = 2;
    while find_sheet(wb, &candidate)?.is_some() {
        let suffix = format!(" ({n})");
        let keep = 31usize.saturating_sub(suffix.chars().count()).min(base.chars().count());
        candidate = format!("{}{suffix}", base.chars().take(keep).collect::<String>());
        n += 1;
    }
    let sheets = wb.obj("Worksheets")?;
    let last = sheets.item(sheets.count()?)?;
    let sheet = sheets.obj_with("Add", &[Var::Missing, Var::Obj(last)])?;
    sheet.put("Name", Var::Str(candidate))?;
    Ok(sheet)
}

/// A cell just right of whatever a sheet already holds, so a new object never covers data.
fn free_anchor(sheet: &Disp, gap: i64) -> R<Disp> {
    let used = sheet.obj("UsedRange")?;
    let first = used.obj("Cells")?.obj_with("Item", &[Var::Int(1), Var::Int(1)])?;
    if used.obj("Rows")?.count()? == 1 && used.obj("Columns")?.count()? == 1 && blank(&first.str("Text")?) {
        return sheet.obj_with("Range", &[Var::Str("A3".into())]);
    }
    sheet.obj("Cells")?.obj_with("Item", &[Var::Int(used.int("Row")?), Var::Int(used.int("Column")? + used.obj("Columns")?.count()? + gap)])
}

fn find_chart(wb: &Disp, name: &str) -> R<(Disp, Disp)> {
    if blank(name) {
        bail!("No chart name was given. Use action \"list\" to see the charts.");
    }
    let mut known = Vec::new();
    for ws in wb.obj("Worksheets")?.each()? {
        let objects = ws.obj("ChartObjects")?;
        for i in 1..=objects.count()? {
            let co = objects.item(i)?;
            let co_name = co.str("Name")?;
            if co_name == name {
                return Ok((co, ws));
            }
            known.push(format!("{}!{co_name}", ws.str("Name")?));
        }
    }
    let book = wb.str("Name")?;
    if known.is_empty() {
        bail!("There are no charts in {book}.");
    }
    bail!("No chart named '{name}' in {book}. Charts: {}.", known.join(", "))
}

/// A chart as it actually is. Each series' SERIES formula is the ground truth of what is plotted - a chart
/// that looks right with the wrong column behind it is the mistake a picture does not show.
fn chart_summary(object: &Disp, sheet: &Disp) -> R<Value> {
    let chart = object.obj("Chart")?;
    let mut summary = Map::new();
    summary.insert("name".into(), json!(object.str("Name")?));
    summary.insert("sheet".into(), json!(sheet.str("Name")?));
    summary.insert("at".into(), json!(object.obj("TopLeftCell")?.address()?));
    summary.insert("to".into(), json!(object.obj("BottomRightCell")?.address()?));
    summary.insert("type".into(), json!(chart.int("ChartType").map(chart_type_name).unwrap_or_else(|_| "unknown".into())));
    if chart.flag("HasTitle").unwrap_or(false) {
        if let Ok(title) = chart.obj("ChartTitle").and_then(|t| t.str("Text")) {
            summary.insert("title".into(), json!(title));
        }
    }
    if let Ok(Var::Obj(_)) = chart.get("PivotLayout") {
        summary.insert("pivot".into(), json!(true));
    }
    let mut series = Vec::new();
    if let Ok(all) = chart.obj("SeriesCollection") {
        if let Ok(n) = all.count() {
            for i in 1..=n {
                let Ok(one) = all.item(i) else { continue };
                let mut entry = Map::new();
                entry.insert("name".into(), json!(one.str("Name").unwrap_or_default()));
                if let Ok(f) = one.str("Formula") {
                    entry.insert("formula".into(), json!(f));
                }
                if let Ok(t) = one.int("ChartType") {
                    entry.insert("type".into(), json!(chart_type_name(t)));
                }
                if one.int("AxisGroup").ok() == Some(2) {
                    entry.insert("secondaryAxis".into(), json!(true));
                }
                series.push(Value::Object(entry));
            }
        }
    }
    summary.insert("series".into(), Value::Array(series));
    Ok(Value::Object(summary))
}

/// Everything about a chart's look a request can set. Notes rather than failures for what a chart type
/// simply does not have - a pie has no axes - but a named series that does not exist is a wrong instruction.
fn set_chart_options(chart: &Disp, r: &Value) -> R<Vec<String>> {
    let mut notes = Vec::new();
    if present(r, "title") {
        let title = s(r, "title");
        if title.is_empty() {
            chart.put("HasTitle", Var::Bool(false))?;
        } else {
            chart.put("HasTitle", Var::Bool(true))?;
            chart.obj("ChartTitle")?.put("Text", Var::Str(title))?;
        }
    }
    for (key, kind, label) in [("xAxisTitle", 1, "category (x)"), ("yAxisTitle", 2, "value (y)")] {
        if !present(r, key) {
            continue;
        }
        let value = s(r, key);
        let set = (|| -> R<()> {
            let axis = chart.obj_with("Axes", &[Var::Int(kind)])?;
            if value.is_empty() {
                axis.put("HasTitle", Var::Bool(false))
            } else {
                axis.put("HasTitle", Var::Bool(true))?;
                axis.obj("AxisTitle")?.put("Text", Var::Str(value.clone()))
            }
        })();
        if set.is_err() {
            notes.push(format!("This kind of chart has no {label} axis, so that title was not set."));
        }
    }
    if present(r, "valueFormat") {
        let set = chart.obj_with("Axes", &[Var::Int(2)]).and_then(|a| a.obj("TickLabels")).and_then(|t| t.put("NumberFormat", Var::Str(s(r, "valueFormat"))));
        if set.is_err() {
            notes.push("This kind of chart has no value axis, so the number format was not set.".into());
        }
    }
    if present(r, "legend") {
        let place = s(r, "legend");
        if place == "none" {
            chart.put("HasLegend", Var::Bool(false))?;
        } else {
            chart.put("HasLegend", Var::Bool(true))?;
            let position = match place.as_str() {
                "bottom" => Some(-4107),
                "top" => Some(-4160),
                "right" => Some(-4152),
                "left" => Some(-4131),
                _ => None,
            };
            if let Some(p) = position {
                chart.obj("Legend")?.put("Position", Var::Int(p))?;
            }
        }
    }
    if present(r, "series") {
        let all = chart.obj("SeriesCollection")?;
        for wanted in list(r, "series") {
            if wanted.is_null() {
                continue;
            }
            let wanted_name = s(&wanted, "name");
            let mut names = Vec::new();
            let mut matched = None;
            for i in 1..=all.count()? {
                let one = all.item(i)?;
                let n = one.str("Name")?;
                if n == wanted_name {
                    matched = Some(one);
                }
                names.push(n);
            }
            let Some(one) = matched else {
                bail!("The chart has no series called '{wanted_name}'. Its series: {}.", names.join(", "));
            };
            if present(&wanted, "type") {
                one.put("ChartType", Var::Int(chart_type_code(&s(&wanted, "type"))?))?;
            }
            if present(&wanted, "secondaryAxis") {
                one.put("AxisGroup", Var::Int(if truthy(&wanted, "secondaryAxis") { 2 } else { 1 }))?;
            }
        }
    }
    if present(r, "dataLabels") {
        let all = chart.obj("SeriesCollection")?;
        for i in 1..=all.count()? {
            all.item(i)?.put("HasDataLabels", Var::Bool(truthy(r, "dataLabels")))?;
        }
    }
    if present(r, "style") {
        if chart.put("ChartStyle", Var::Int(int(r, "style").unwrap_or(0))).is_err() {
            notes.push(format!("Style {} does not exist for this chart, so the style was left as it was.", s(r, "style")));
        }
    }
    Ok(notes)
}

fn set_chart_source(chart: &Disp, source: &Disp, series_in: &str) -> R<()> {
    match series_in {
        "rows" => chart.call("SetSourceData", &[Var::Obj(source.clone()), Var::Int(1)])?,
        "columns" => chart.call("SetSourceData", &[Var::Obj(source.clone()), Var::Int(2)])?,
        _ => chart.call("SetSourceData", &[Var::Obj(source.clone())])?,
    };
    Ok(())
}

fn new_chart(app: &Disp, wb: &Disp, r: &Value) -> R<Value> {
    let kind = chart_type_code(&s(r, "type"))?;
    let data_sheet = worksheet(wb, &s(r, "sheet"))?;
    let source = data_range(&data_sheet, &s(r, "range"))?;
    let name = s(r, "name");
    if !name.is_empty() {
        for ws in wb.obj("Worksheets")?.each()? {
            let objects = ws.obj("ChartObjects")?;
            for i in 1..=objects.count()? {
                if objects.item(i)?.str("Name")? == name {
                    bail!("There is already a chart called '{name}' on '{}'. Pick another name, or update that one.", ws.str("Name")?);
                }
            }
        }
    }
    let mut target = data_sheet.clone();
    let mut added_sheet = false;
    let mut chart_object: Option<Disp> = None;
    let made = (|| -> R<Vec<String>> {
        if !blank(&s(r, "placeOn")) {
            match find_sheet(wb, &s(r, "placeOn"))? {
                Some(existing) => target = existing,
                None => {
                    target = add_named_sheet(wb, &s(r, "placeOn"))?;
                    added_sheet = true;
                }
            }
        }
        let anchor = if !blank(&s(r, "at")) {
            target.obj_with("Range", &[Var::Str(s(r, "at"))])?.obj("Cells")?.obj_with("Item", &[Var::Int(1), Var::Int(1)])?
        } else if added_sheet {
            target.obj_with("Range", &[Var::Str("B2".into())])?
        } else {
            free_anchor(&target, 1)?
        };
        let width = if present(r, "width") { num(r, "width").unwrap_or(480.0) } else { 480.0 };
        let height = if present(r, "height") { num(r, "height").unwrap_or(288.0) } else { 288.0 };
        let (left, top) = (anchor.num("Left")?, anchor.num("Top")?);
        let added = target
            .obj("Shapes")
            .and_then(|shapes| shapes.obj_with("AddChart2", &[Var::Int(-1), Var::Int(kind), Var::Num(left), Var::Num(top), Var::Num(width), Var::Num(height)]))
            .and_then(|shape| target.obj_with("ChartObjects", &[Var::Str(shape.str("Name")?)]));
        let object = match added {
            Ok(object) => object,
            Err(_) => {
                // AddChart2 is Excel 2013 and later; the newer chart types are 2016 and later.
                if kind >= 117 {
                    bail!("This Excel cannot draw a {} chart - that needs Excel 2016 or later. Try column, bar or line.", s(r, "type"));
                }
                let object = target.obj("ChartObjects")?.obj_with("Add", &[Var::Num(left), Var::Num(top), Var::Num(width), Var::Num(height)])?;
                object.obj("Chart")?.put("ChartType", Var::Int(kind))?;
                object
            }
        };
        chart_object = Some(object.clone());
        let chart = object.obj("Chart")?;
        set_chart_source(&chart, &source, &s(r, "seriesIn"))?;
        if !name.is_empty() {
            object.put("Name", Var::Str(name.clone()))?;
        }
        set_chart_options(&chart, r)
    })();
    let notes = match made {
        Ok(notes) => notes,
        Err(e) => {
            if let Some(object) = &chart_object {
                let _ = object.call("Delete", &[]);
            }
            if added_sheet {
                let _ = without_alerts(app, || target.call("Delete", &[]).map(|_| ()));
            }
            return Err(e);
        }
    };
    let object = chart_object.ok_or_else(|| Fail::Msg("The chart was not made.".into()))?;
    Ok(json!({
        "workbook": wb.str("Name")?,
        "source": format!("{}!{}", data_sheet.str("Name")?, source.address()?),
        "chart": chart_summary(&object, &target)?,
        "addedSheet": if added_sheet { json!(target.str("Name")?) } else { Value::Null },
        "notes": notes,
        "saved": wb.flag("Saved")?,
    }))
}

fn find_pivot(wb: &Disp, name: &str) -> R<(Disp, Disp)> {
    if blank(name) {
        bail!("No pivot table name was given. Use action \"list\" to see them.");
    }
    let mut known = Vec::new();
    for ws in wb.obj("Worksheets")?.each()? {
        let tables = ws.obj("PivotTables")?;
        for i in 1..=tables.count()? {
            let pt = tables.item(i)?;
            let pt_name = pt.str("Name")?;
            if pt_name == name {
                return Ok((pt, ws));
            }
            known.push(format!("{}!{pt_name}", ws.str("Name")?));
        }
    }
    let book = wb.str("Name")?;
    if known.is_empty() {
        bail!("There are no pivot tables in {book}.");
    }
    bail!("No pivot table named '{name}' in {book}. Pivot tables: {}.", known.join(", "))
}

/// Names from one of a pivot table's field collections - called as methods, because read as properties they
/// come back empty over COM.
fn pivot_field_names(table: &Disp, which: &str) -> Vec<String> {
    let mut names = Vec::new();
    if let Ok(fields) = table.obj(which) {
        if let Ok(n) = fields.count() {
            for i in 1..=n {
                if let Ok(name) = fields.item(i).and_then(|f| f.str("Name")) {
                    names.push(name);
                }
            }
        }
    }
    names
}

fn pivot_summary(table: &Disp, sheet: &Disp) -> R<Value> {
    Ok(json!({
        "name": table.str("Name")?,
        "sheet": sheet.str("Name")?,
        "location": table.obj("TableRange2")?.address()?,
        "source": table.str("SourceData")?,
        "rows": pivot_field_names(table, "RowFields"),
        "columns": pivot_field_names(table, "ColumnFields"),
        "values": pivot_field_names(table, "DataFields"),
        "filters": pivot_field_names(table, "PageFields"),
    }))
}

/// A pivot table's body as displayed, bounded, so the model can report the numbers it made.
fn range_text(range: &Disp, max_rows: i64, max_cols: i64) -> R<Value> {
    let row_count = range.obj("Rows")?.count()?;
    let col_count = range.obj("Columns")?.count()?;
    let cells = range.obj("Cells")?;
    let mut out = Vec::new();
    for r in 1..=row_count.min(max_rows) {
        let mut line = Vec::new();
        for c in 1..=col_count.min(max_cols) {
            line.push(cells.obj_with("Item", &[Var::Int(r), Var::Int(c)])?.str("Text")?);
        }
        out.push(line);
    }
    Ok(json!({ "rows": out, "totalRows": row_count, "totalColumns": col_count }))
}

fn resolve_pivot_field(headers: &[String], name: &str) -> R<String> {
    match headers.iter().find(|h| *h == name) {
        Some(h) => Ok(h.clone()),
        None => bail!("The data has no column called '{name}'. Its columns: {}.", headers.join(", ")),
    }
}

struct PivotValue {
    field: String,
    function: i64,
    show_as: (String, i64),
    caption: String,
    number_format: String,
}

fn new_pivot(app: &Disp, wb: &Disp, r: &Value) -> R<Value> {
    let source_sheet = worksheet(wb, &s(r, "sheet"))?;
    let source = data_range(&source_sheet, &s(r, "range"))?;
    if source.obj("Areas")?.count()? > 1 {
        bail!("A pivot table is made from one block of data, not several ranges.");
    }
    if source.obj("Rows")?.count()? < 2 {
        bail!("A pivot table needs a header row and at least one row of data.");
    }
    let headers = range_headers(&source)?;
    let source_cells = source.obj("Cells")?;
    for (i, h) in headers.iter().enumerate() {
        if blank(h) {
            let cell = source_cells.obj_with("Item", &[Var::Int(1), Var::Int(i as i64 + 1)])?.address()?;
            bail!("The data's column {} (header cell {cell}) has no heading. Every column a pivot table reads needs one.", i + 1);
        }
    }
    // Every field is checked before anything is created, so a typo costs nothing.
    let names = |key: &str| -> R<Vec<String>> {
        list(r, key).iter().filter(|v| !v.is_null()).map(|v| resolve_pivot_field(&headers, v.as_str().unwrap_or(&v.to_string()))).collect()
    };
    let (rows, columns, filters) = (names("rows")?, names("columns")?, names("filters")?);
    let mut values = Vec::new();
    for v in list(r, "values") {
        if v.is_null() {
            continue;
        }
        let function_name = if blank(&s(&v, "summarize")) { "sum".to_string() } else { s(&v, "summarize") };
        let Some((_, function)) = PIVOT_FUNCTIONS.iter().find(|(n, _)| *n == function_name) else {
            bail!("Unknown summary '{function_name}'. Use one of: {}.", names_of(PIVOT_FUNCTIONS));
        };
        let show_name = if blank(&s(&v, "showAs")) { "normal".to_string() } else { s(&v, "showAs") };
        let Some((_, show_code)) = PIVOT_SHOW_AS.iter().find(|(n, _)| *n == show_name) else {
            bail!("Unknown 'show as' '{show_name}'. Use one of: {}.", names_of(PIVOT_SHOW_AS));
        };
        values.push(PivotValue {
            field: resolve_pivot_field(&headers, &s(&v, "field"))?,
            function: *function,
            show_as: (show_name, *show_code),
            caption: s(&v, "caption"),
            number_format: s(&v, "numberFormat"),
        });
    }
    if rows.len() + columns.len() + values.len() == 0 {
        bail!("Name at least one column to put in rows, columns or values.");
    }
    let name = s(r, "name");
    if !name.is_empty() {
        for ws in wb.obj("Worksheets")?.each()? {
            let tables = ws.obj("PivotTables")?;
            for i in 1..=tables.count()? {
                if tables.item(i)?.str("Name")? == name {
                    bail!("There is already a pivot table called '{name}' on '{}'.", ws.str("Name")?);
                }
            }
        }
    }

    let mut target: Option<Disp> = None;
    let mut added_sheet = false;
    let mut table: Option<Disp> = None;
    let mut chart_name: Option<String> = None;
    let made = (|| -> R<()> {
        if !blank(&s(r, "placeOn")) {
            target = find_sheet(wb, &s(r, "placeOn"))?;
        }
        if target.is_none() {
            let sheet_name = if blank(&s(r, "placeOn")) { format!("Pivot of {}", source_sheet.str("Name")?) } else { s(r, "placeOn") };
            target = Some(add_named_sheet(wb, &sheet_name)?);
            added_sheet = true;
        }
        let place = target.clone().expect("set above");
        let destination = if !blank(&s(r, "at")) {
            place.obj_with("Range", &[Var::Str(s(r, "at"))])?.obj("Cells")?.obj_with("Item", &[Var::Int(1), Var::Int(1)])?
        } else if added_sheet {
            place.obj_with("Range", &[Var::Str("A3".into())])?
        } else {
            free_anchor(&place, 2)?
        };
        // An R1C1 string with the sheet quoted: the form PivotCaches.Create documents, and the one that
        // survives a sheet name with spaces or an apostrophe.
        let source_ref = format!("'{}'!{}", source_sheet.str("Name")?.replace('\'', "''"), source.str_with("Address", &[Var::Bool(true), Var::Bool(true), Var::Int(-4150)])?);
        let cache = wb.obj("PivotCaches")?.obj_with("Create", &[Var::Int(1), Var::Str(source_ref)])?;
        let made_table = if name.is_empty() {
            cache.obj_with("CreatePivotTable", &[Var::Obj(destination)])?
        } else {
            cache.obj_with("CreatePivotTable", &[Var::Obj(destination), Var::Str(name.clone())])?
        };
        table = Some(made_table.clone());
        made_table.put("ManualUpdate", Var::Bool(true))?;
        for (fields, orientation) in [(&rows, 1), (&columns, 2), (&filters, 3)] {
            for (position, f) in fields.iter().enumerate() {
                let field = made_table.obj_with("PivotFields", &[Var::Str(f.clone())])?;
                field.put("Orientation", Var::Int(orientation))?;
                field.put("Position", Var::Int(position as i64 + 1))?;
            }
        }
        for v in &values {
            let data_field = made_table.obj_with("AddDataField", &[Var::Obj(made_table.obj_with("PivotFields", &[Var::Str(v.field.clone())])?), Var::Missing, Var::Int(v.function)])?;
            if !v.caption.is_empty() {
                // A caption may not equal a source column's name; Excel's own workaround is a space.
                let mut caption = v.caption.clone();
                if headers.contains(&caption) {
                    caption.push(' ');
                }
                data_field.put("Caption", Var::Str(caption))?;
            }
            if !v.number_format.is_empty() {
                data_field.put("NumberFormat", Var::Str(v.number_format.clone()))?;
            }
            if v.show_as.0 != "normal" {
                data_field.put("Calculation", Var::Int(v.show_as.1))?;
            }
        }
        if !blank(&s(r, "layout")) {
            let layout = match s(r, "layout").as_str() {
                "compact" => 0,
                "tabular" => 1,
                "outline" => 2,
                other => bail!("Unknown layout '{other}'. Use compact, tabular or outline."),
            };
            made_table.call("RowAxisLayout", &[Var::Int(layout)])?;
        }
        // The total row at the bottom is Excel's ColumnGrand; the total column on the right is RowGrand.
        if present(r, "grandTotalRow") {
            made_table.put("ColumnGrand", Var::Bool(truthy(r, "grandTotalRow")))?;
        }
        if present(r, "grandTotalColumn") {
            made_table.put("RowGrand", Var::Bool(truthy(r, "grandTotalColumn")))?;
        }
        made_table.put("ManualUpdate", Var::Bool(false))?;
        if !blank(&s(r, "chartType")) {
            let code = chart_type_code(&s(r, "chartType"))?;
            let around = made_table.obj("TableRange2")?;
            let shape = place.obj("Shapes")?.obj_with(
                "AddChart2",
                &[Var::Int(-1), Var::Int(code), Var::Num(around.num("Left")? + around.num("Width")? + 20.0), Var::Num(around.num("Top")?), Var::Num(480.0), Var::Num(288.0)],
            )?;
            // A chart whose source is a pivot table becomes a pivot chart, following its filters.
            shape.obj("Chart")?.call("SetSourceData", &[Var::Obj(made_table.obj("TableRange1")?)])?;
            chart_name = Some(shape.str("Name")?);
        }
        Ok(())
    })();
    if let Err(e) = made {
        if let Some(t) = &table {
            let _ = t.obj("TableRange2").and_then(|range| range.call("Clear", &[]));
        }
        if added_sheet {
            if let Some(t) = &target {
                let _ = without_alerts(app, || t.call("Delete", &[]).map(|_| ()));
            }
        }
        return Err(e);
    }
    let table = table.ok_or_else(|| Fail::Msg("The pivot table was not made.".into()))?;
    let target = target.ok_or_else(|| Fail::Msg("The pivot table was not made.".into()))?;
    Ok(json!({
        "workbook": wb.str("Name")?,
        "source": format!("{}!{}", source_sheet.str("Name")?, source.address()?),
        "pivot": pivot_summary(&table, &target)?,
        "preview": range_text(&table.obj("TableRange1")?, 40, 12)?,
        "addedSheet": if added_sheet { json!(target.str("Name")?) } else { Value::Null },
        "chart": chart_name,
        "saved": wb.flag("Saved")?,
    }))
}

// ─── Outlook helpers ─────────────────────────────────────────────────────────

/// Every item of a collection, in order, stopping when `each` says so. `GetFirst`/`GetNext` where the
/// collection has them (Outlook's Items, which read lazily from the server), the enumerator otherwise.
fn for_each_item(items: &Disp, mut each: impl FnMut(&Disp) -> bool) -> R<()> {
    if let Ok(first) = items.get("GetFirst") {
        let mut current = first;
        while let Var::Obj(item) = current {
            if !each(&item) {
                return Ok(());
            }
            current = items.get("GetNext")?;
        }
        return Ok(());
    }
    for item in items.each()? {
        if !each(&item) {
            break;
        }
    }
    Ok(())
}

/// Splits a folder path into its parts: on backslash only (an Outlook folder name may itself contain a `/`),
/// or leniently on either, for a path somebody typed with slashes. Blanks dropped, so a trailing separator
/// is not an unnamed folder.
fn split_folder_path(path: &str, lenient: bool) -> Vec<String> {
    path.split(|c| c == '\\' || (lenient && c == '/')).map(str::trim).filter(|p| !p.is_empty()).map(str::to_string).collect()
}

fn child_folder(parent: &Disp, name: &str) -> Option<Disp> {
    let children = parent.obj("Folders").and_then(|f| f.each()).ok()?;
    for child in &children {
        if child.str("Name").ok().as_deref() == Some(name) {
            return Some(child.clone());
        }
    }
    let lower = name.to_lowercase();
    children.into_iter().find(|child| child.str("Name").map(|n| n.to_lowercase() == lower).unwrap_or(false))
}

fn folder_by_parts(root: &Disp, parts: &[String]) -> Option<Disp> {
    let mut current = root.clone();
    for part in parts {
        current = child_folder(&current, part)?;
    }
    Some(current)
}

struct Resolved {
    folder: Disp,
    canonical: String,
    how: &'static str,
}

/// Resolving a folder path the way a person would write it, and reporting the canonical path it actually
/// resolved to (what gets stored). Strict reading first - a `/` is part of a name in a path from
/// outlook_folders - then lenient; trying them the other way round silently lost every folder with a slash.
fn resolve_folder(ns: &Disp, path: &str) -> R<Resolved> {
    if blank(path) {
        let inbox = ns.obj_with("GetDefaultFolder", &[Var::Int(6)])?;
        let canonical = format!("{}\\{}", inbox.obj("Parent")?.str("Name")?, inbox.str("Name")?);
        return Ok(Resolved { folder: inbox, canonical, how: "default inbox" });
    }
    for lenient in [false, true] {
        let parts = split_folder_path(path, lenient);
        if parts.is_empty() {
            continue;
        }
        if let Some(found) = find_folder_by_parts(ns, &parts)? {
            return Ok(found);
        }
        // A path with no slash in it reads identically both ways; do not walk the mailbox twice.
        if !path.contains('/') {
            break;
        }
    }
    bail!("No folder matches '{path}'. Use outlook_folders to see the exact paths, and copy one.")
}

/// Tried most specific first, so an exact store-rooted path can never be shadowed by a lucky match deeper in
/// another mailbox: (1) store-rooted, exactly as outlook_folders prints it; (2) rooted at the default mail
/// store, so `Inbox\Alerts` means what it obviously means (`GetDefaultFolder(6).Parent`); (3) anywhere, only
/// when unambiguous - two mailboxes each with `Inbox\Alerts` is real, and picking one would index the wrong
/// mailbox for months.
fn find_folder_by_parts(ns: &Disp, parts: &[String]) -> R<Option<Resolved>> {
    let stores = ns.obj("Folders")?.each()?;
    for store in &stores {
        if store.str("Name").map(|n| n.eq_ignore_ascii_case(&parts[0])).unwrap_or(false) {
            if let Some(found) = folder_by_parts(store, &parts[1..]) {
                let canonical = canonical_folder_path(&found);
                return Ok(Some(Resolved { folder: found, canonical, how: "store-rooted" }));
            }
        }
    }
    if let Ok(default_store) = ns.obj_with("GetDefaultFolder", &[Var::Int(6)]).and_then(|inbox| inbox.obj("Parent")) {
        if let Some(found) = folder_by_parts(&default_store, parts) {
            let canonical = canonical_folder_path(&found);
            return Ok(Some(Resolved { folder: found, canonical, how: "default mailbox" }));
        }
    }
    let matches: Vec<Disp> = stores.iter().filter_map(|store| folder_by_parts(store, parts)).collect();
    if matches.len() == 1 {
        let found = matches.into_iter().next().expect("one");
        let canonical = canonical_folder_path(&found);
        return Ok(Some(Resolved { folder: found, canonical, how: "matched in one mailbox" }));
    }
    if matches.len() > 1 {
        let places: Vec<String> = matches.iter().map(canonical_folder_path).collect();
        bail!("'{}' exists in more than one mailbox ({}). Give the full path starting with the mailbox name.", parts.join("\\"), places.join(", "));
    }
    // Not found is None rather than an error: the caller may still have another reading of the path to try.
    Ok(None)
}

/// The path Outlook itself would print, built by walking back up. A folder's Class is 2 (olFolder); the
/// store's parent is the Namespace (Class 1), whose name is not part of a path.
fn canonical_folder_path(folder: &Disp) -> String {
    let mut names = Vec::new();
    let mut current = folder.clone();
    for _ in 0..32 {
        names.insert(0, current.str("Name").unwrap_or_default());
        match current.obj("Parent") {
            Ok(parent) if parent.int("Class").ok() == Some(2) => current = parent,
            _ => break,
        }
    }
    names.join("\\")
}

/// Folders worth comparing against, bounded so a large mailbox cannot stall the check.
fn folder_candidates(root: &Disp, depth: u32) -> Vec<Disp> {
    let mut found = Vec::new();
    if depth > 3 {
        return found;
    }
    if let Ok(children) = root.obj("Folders").and_then(|f| f.each()) {
        for child in children {
            found.push(child.clone());
            found.extend(folder_candidates(&child, depth + 1));
            if found.len() > 300 {
                break;
            }
        }
    }
    found
}

/// A folder by path, however it was written; the default Inbox for none.
fn outlook_folder(ns: &Disp, path: &str) -> R<Disp> {
    if blank(path) {
        return ns.obj_with("GetDefaultFolder", &[Var::Int(6)]);
    }
    Ok(resolve_folder(ns, path)?.folder)
}

// ─── Small things ────────────────────────────────────────────────────────────

fn push_unique(list: &mut Vec<String>, value: &str) {
    if !list.iter().any(|v| v == value) {
        list.push(value.to_string());
    }
}

fn first_chars(text: &str, n: usize) -> String {
    text.chars().take(n).collect()
}

fn file_name(path: &str) -> String {
    Path::new(path).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| path.to_string())
}

/// A full path as Windows writes it, without the `\\?\` prefix `canonicalize` adds.
fn absolute(path: &str) -> String {
    std::path::absolute(path).unwrap_or_else(|_| PathBuf::from(path)).to_string_lossy().to_string()
}

fn temp_file(prefix: &str, suffix: &str) -> String {
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    std::env::temp_dir().join(format!("{prefix}{}{stamp:x}{suffix}", std::process::id())).to_string_lossy().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses_carry_past_z_as_excel_does() {
        assert_eq!(cell_address(1, 1), "A1");
        assert_eq!(cell_address(7, 26), "Z7");
        assert_eq!(cell_address(3, 27), "AA3");
        assert_eq!(cell_address(9, 703), "AAA9");
    }

    #[test]
    fn error_values_read_as_the_text_in_the_cell() {
        assert_eq!(cell_json(&Var::Error(-2146826281)), json!("#DIV/0!"));
        assert_eq!(cell_json(&Var::Error(-2146826246)), json!("#N/A"));
        assert_eq!(cell_json(&Var::Num(5.0)), json!(5));
        assert_eq!(cell_json(&Var::Num(0.5)), json!(0.5));
    }

    #[test]
    fn folder_paths_split_strictly_first() {
        assert_eq!(split_folder_path("box\\Inbox\\Prod/Test", false), vec!["box", "Inbox", "Prod/Test"]);
        assert_eq!(split_folder_path("Inbox/Alerts\\", true), vec!["Inbox", "Alerts"]);
    }

    #[test]
    fn dates_the_model_writes_are_read() {
        assert_eq!(parse_local_date("2026-03-01").unwrap(), (2026, 3, 1, 0, 0, 0));
        assert_eq!(parse_local_date("2026-03-01T09:30").unwrap(), (2026, 3, 1, 9, 30, 0));
        assert_eq!(add_days((2026, 2, 28, 0, 0, 0), 1), (2026, 3, 1, 0, 0, 0));
        assert!(parse_local_date("next tuesday").is_err());
    }

    #[test]
    fn chart_and_pivot_names_map_to_excel_constants() {
        assert_eq!(chart_type_code("column").unwrap(), 51);
        assert_eq!(chart_type_name(-4111), "combo");
        assert!(chart_type_code("sparkly").is_err());
        assert_eq!(PIVOT_FUNCTIONS.iter().find(|(n, _)| *n == "sum").unwrap().1, -4157);
    }

    #[test]
    fn only_open_and_create_may_start_excel() {
        let whole = include_str!("office.rs");
        let source = &whole[..whole.find("#[cfg(test)]").unwrap()];
        let callers: Vec<&str> = source.lines().filter(|l| l.contains("self.start_excel()")).collect();
        assert_eq!(callers.len(), 2, "{callers:?}");
        assert_eq!(source.matches("com::create_object(").count(), 1);
        // Outlook is attach-only, always.
        assert!(!source.contains("create_object(OUTLOOK)"));
    }

    /// Every Excel operation against a real Excel, in a private hidden instance with a scratch workbook in the
    /// temp folder - never the user's. Opt in with LC_EXCEL_E2E=1; `excel.open` and `excel.create` are left out
    /// because they make Excel visible by design.
    #[test]
    #[ignore]
    fn excel_live() {
        if std::env::var("LC_EXCEL_E2E").is_err() {
            return;
        }
        com::start();
        let app = com::create_object(EXCEL).expect("Excel starts");
        let path = temp_file("lc-office-e2e-", ".xlsx");
        let wb = app.obj("Workbooks").unwrap().obj("Add").unwrap();
        wb.call("SaveAs", &[Var::Str(path.clone()), Var::Int(51)]).unwrap();
        let name = wb.str("Name").unwrap();
        let mut worker = Worker::default();
        worker.apps.insert(EXCEL.to_string(), app.clone());
        let ask = |worker: &mut Worker, request: Value| -> Value {
            let mut request = request;
            request["workbook"] = json!(name);
            match worker.with_retry(&request) {
                Ok(v) => v,
                Err(e) => panic!("{}: {} ({})", request["op"], e.text(), e.code()),
            }
        };
        let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let sheet = ask(&mut worker, json!({ "op": "excel.sheets", "action": "list" }))["sheets"][0].as_str().unwrap().to_string();
            // A block written in one go, formulas included, read back with the error named.
            let written = ask(&mut worker, json!({ "op": "excel.writeRange", "sheet": sheet, "cell": "A1", "values": [["Region", "Sales"], ["North", 10], ["South", 0], ["East", 30], ["Ratio", "=B2/B3"]] }));
            assert_eq!(written["written"], json!(10));
            assert_eq!(written["range"], json!("A1:B5"));
            let read = ask(&mut worker, json!({ "op": "excel.readRange", "sheet": sheet, "range": "A1:B5" }));
            let cells = read["cells"].as_array().unwrap();
            assert_eq!(cells[3]["value"], json!(10));
            assert_eq!(cells[9]["value"], json!("#DIV/0!"));
            assert_eq!(cells[9]["formula"], json!("=B2/B3"));
            assert_eq!(read["exactText"], json!(true));
            // Overwritten cells are reported.
            let again = ask(&mut worker, json!({ "op": "excel.writeRange", "sheet": sheet, "cell": "B2", "values": [[11]] }));
            assert_eq!(again["overwritten"][0]["was"], json!("10"));
            // The trace follows a formula to its precedents.
            let trace = ask(&mut worker, json!({ "op": "excel.trace", "sheet": sheet, "cell": "B5" }));
            assert!(trace["nodes"].as_array().unwrap().len() >= 2, "{trace}");
            let evaluated = ask(&mut worker, json!({ "op": "excel.evaluate", "sheet": sheet, "expression": "=SUM(B2:B4)" }));
            assert_eq!(evaluated["value"], json!("41"), "{evaluated}");
            let calc = ask(&mut worker, json!({ "op": "excel.calculate", "sheet": sheet, "range": "B2:B5" }));
            assert_eq!(calc["scope"], json!("range"));
            // Sheets: add, rename, copy, move, delete.
            ask(&mut worker, json!({ "op": "excel.sheets", "action": "add", "sheet": "Extra" }));
            ask(&mut worker, json!({ "op": "excel.sheets", "action": "rename", "sheet": "Extra", "newName": "Spare" }));
            ask(&mut worker, json!({ "op": "excel.sheets", "action": "copy", "sheet": "Spare", "newName": "Spare2" }));
            ask(&mut worker, json!({ "op": "excel.sheets", "action": "move", "sheet": "Spare2", "position": 1 }));
            let after = ask(&mut worker, json!({ "op": "excel.sheets", "action": "delete", "sheet": "Spare" }));
            assert_eq!(after["sheets"][0], json!("Spare2"), "{after}");
            ask(&mut worker, json!({ "op": "excel.sheets", "action": "delete", "sheet": "Spare2" }));
            // A chart over the block, its series formula, a picture of it, then gone.
            let shape = ask(&mut worker, json!({ "op": "excel.rangeShape", "sheet": sheet, "range": "A1:B4" }));
            assert_eq!(shape["headers"], json!(["Region", "Sales"]));
            let chart = ask(&mut worker, json!({ "op": "excel.chart", "action": "create", "sheet": sheet, "range": "A1:B4", "type": "column", "name": "Sales chart", "title": "Sales" }));
            assert!(chart["chart"]["series"][0]["formula"].as_str().unwrap().contains("SERIES"), "{chart}");
            let picture = ask(&mut worker, json!({ "op": "excel.chart", "action": "picture", "name": "Sales chart" }));
            let file = picture["file"].as_str().unwrap().to_string();
            assert!(std::fs::metadata(&file).unwrap().len() > 100);
            let _ = std::fs::remove_file(file);
            let listed = ask(&mut worker, json!({ "op": "excel.chart", "action": "list" }));
            assert_eq!(listed["charts"].as_array().unwrap().len(), 1);
            ask(&mut worker, json!({ "op": "excel.chart", "action": "delete", "name": "Sales chart" }));
            // A pivot table: made on a new sheet, read, removed.
            let pivot = ask(&mut worker, json!({ "op": "excel.pivot", "action": "create", "sheet": sheet, "range": "A1:B4", "rows": ["Region"], "values": [{ "field": "Sales", "summarize": "sum" }], "name": "ByRegion" }));
            assert_eq!(pivot["pivot"]["rows"], json!(["Region"]), "{pivot}");
            assert!(pivot["preview"]["rows"].as_array().unwrap().len() >= 4, "{pivot}");
            let read_pivot = ask(&mut worker, json!({ "op": "excel.pivot", "action": "read", "name": "ByRegion" }));
            assert_eq!(read_pivot["pivot"]["values"].as_array().unwrap().len(), 1);
            ask(&mut worker, json!({ "op": "excel.pivot", "action": "delete", "name": "ByRegion" }));
            // A refused request comes back as a sentence, not a crash.
            let missing = worker.with_retry(&json!({ "op": "excel.readRange", "workbook": name, "sheet": "Nope", "range": "A1" }));
            assert!(missing.err().unwrap().text().contains("No sheet named 'Nope'"));
            let diagnosis = ask(&mut worker, json!({ "op": "excel.diagnose" }));
            assert!(diagnosis["excelProcesses"].as_u64().unwrap() >= 1, "{diagnosis}");
        }));
        let _ = wb.call("Close", &[Var::Bool(false)]);
        let _ = app.call("Quit", &[]);
        let _ = std::fs::remove_file(&path);
        if let Err(e) = outcome {
            std::panic::resume_unwind(e);
        }
    }

    #[test]
    fn only_the_scheduled_send_sends_mail() {
        let whole = include_str!("office.rs");
        let source = &whole[..whole.find("#[cfg(test)]").unwrap()];
        assert_eq!(source.matches("\"Send\"").count(), 1);
        let send = &source[source.find("fn outlook_send(").unwrap()..source.find("/// Shows one message in Outlook's own read window.").unwrap()];
        assert!(send.contains("mail.call(\"Send\""));
        assert!(!source.contains("olSend"));
    }
}
