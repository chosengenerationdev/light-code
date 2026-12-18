//! `fire-fs` op `screen`: screenshots for tutorials (asked for: "tools to take screenshots and add markers on the
//! screen grab, so that it can be used for preparing tutorials ... a red outline rectangle around the button").
//!
//! - `action: "windows"` lists the visible top-level windows: title, process, where they are.
//! - `action: "capture"` writes a PNG of one window (`window`, a title or part of one), the whole screen (`screen`)
//!   or a part of it (`region`, in screen pixels) to `out`, and - for a window - lists its named controls with where
//!   they are in the picture (`elements`), read through Windows UI Automation. That list is what lets a marker be put
//!   around "the Acknowledge button" exactly, instead of where a model guesses it is.
//!
//! A window is drawn with `PrintWindow(PW_RENDERFULLCONTENT)`, which includes WebView2 content and works when the
//! window is partly covered; it is cropped to the frame Windows shows (DWM's extended frame bounds), so the invisible
//! resize borders are not in the picture. The screen is copied from the desktop. Everything is in physical pixels
//! (the process is per-monitor DPI aware), so the controls' positions match the picture. Nothing is clicked, typed
//! or changed: it only reads.

use serde_json::Value;

/// Larger than any real screen layout; a bigger request is a mistake, not a picture.
const MAX_SIDE: i32 = 16_384;
/// Controls kept per capture: a busy window has thousands of nameless containers; named ones are what a tutorial points at.
const MAX_ELEMENTS: usize = 1500;

pub fn run(r: &Value) -> Result<Value, String> {
    #[cfg(windows)]
    {
        imp::run(r)
    }
    #[cfg(not(windows))]
    {
        let _ = r;
        Err("Screenshots are taken on Windows only.".into())
    }
}

/// A PNG of an RGB picture (8 bits a channel), each row filtered the way that compresses best - screenshots are
/// mostly flat colour, so this keeps them small.
pub fn encode_png(width: u32, height: u32, rgb: &[u8]) -> Result<Vec<u8>, String> {
    use flate2::{write::ZlibEncoder, Compression};
    use std::io::Write;
    let stride = width as usize * 3;
    if rgb.len() != stride * height as usize {
        return Err("The picture's size does not match its pixels.".into());
    }
    let mut raw = Vec::with_capacity((stride + 1) * height as usize);
    let mut candidates: [Vec<u8>; 3] = [vec![0; stride], vec![0; stride], vec![0; stride]];
    for y in 0..height as usize {
        let row = &rgb[y * stride..(y + 1) * stride];
        let above = if y == 0 { None } else { Some(&rgb[(y - 1) * stride..y * stride]) };
        for x in 0..stride {
            let left = if x >= 3 { row[x - 3] } else { 0 };
            let up = above.map(|a| a[x]).unwrap_or(0);
            candidates[0][x] = row[x];
            candidates[1][x] = row[x].wrapping_sub(left);
            candidates[2][x] = row[x].wrapping_sub(up);
        }
        let score = |c: &Vec<u8>| -> u64 { c.iter().map(|&b| (b as i8).unsigned_abs() as u64).sum() };
        let (best, _) = candidates.iter().enumerate().map(|(i, c)| (i, score(c))).min_by_key(|(_, s)| *s).unwrap_or((0, 0));
        raw.push(best as u8); // 0 None, 1 Sub, 2 Up
        raw.extend_from_slice(&candidates[best]);
    }
    let mut z = ZlibEncoder::new(Vec::new(), Compression::new(6));
    z.write_all(&raw).map_err(|e| e.to_string())?;
    let data = z.finish().map_err(|e| e.to_string())?;
    let mut out = vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&width.to_be_bytes());
    ihdr.extend_from_slice(&height.to_be_bytes());
    ihdr.extend_from_slice(&[8, 2, 0, 0, 0]);
    chunk(&mut out, b"IHDR", &ihdr);
    chunk(&mut out, b"IDAT", &data);
    chunk(&mut out, b"IEND", &[]);
    Ok(out)
}

fn chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    out.extend_from_slice(kind);
    out.extend_from_slice(data);
    let mut crc = 0xffff_ffffu32;
    for &byte in kind.iter().chain(data.iter()) {
        crc ^= byte as u32;
        for _ in 0..8 {
            crc = if crc & 1 != 0 { 0xedb8_8320 ^ (crc >> 1) } else { crc >> 1 };
        }
    }
    out.extend_from_slice(&(!crc).to_be_bytes());
}

/// Which window a title means: an exact title (case ignored) first, else the only one containing it; several
/// containing it and none exact is refused with their titles, so the wrong window is never captured.
pub fn pick_window<'a>(wanted: &str, titles: &'a [(isize, String)]) -> Result<&'a (isize, String), String> {
    let wanted_lower = wanted.trim().to_lowercase();
    if wanted_lower.is_empty() {
        return Err("Name the window to capture - its title or part of it.".into());
    }
    if let Some(exact) = titles.iter().find(|(_, t)| t.to_lowercase() == wanted_lower) {
        return Ok(exact);
    }
    let matching: Vec<&(isize, String)> = titles.iter().filter(|(_, t)| t.to_lowercase().contains(&wanted_lower)).collect();
    match matching.len() {
        0 => Err(format!("No visible window's title contains \"{wanted}\". Visible windows: {}.", titles.iter().take(20).map(|(_, t)| format!("\"{t}\"")).collect::<Vec<_>>().join(", "))),
        1 => Ok(matching[0]),
        _ => Err(format!("Several windows' titles contain \"{wanted}\" - give more of the title: {}.", matching.iter().take(12).map(|(_, t)| format!("\"{t}\"")).collect::<Vec<_>>().join(", "))),
    }
}

#[cfg(windows)]
mod imp {
    use super::{encode_png, pick_window, MAX_SIDE};
    use serde_json::{json, Value};
    use std::path::Path;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows_sys::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS};
    use windows_sys::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, CAPTUREBLT, DIB_RGB_COLORS, SRCCOPY,
    };
    use windows_sys::Win32::Storage::Xps::PrintWindow;
    use windows_sys::Win32::UI::HiDpi::{SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetSystemMetrics, GetWindowRect, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindowVisible, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
    };

    const PW_RENDERFULLCONTENT: u32 = 2;

    pub fn run(r: &Value) -> Result<Value, String> {
        unsafe {
            SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        }
        match r.get("action").and_then(Value::as_str).unwrap_or("capture") {
            "windows" => Ok(json!({ "ok": true, "windows": windows_list() })),
            "capture" => capture(r),
            other => Err(format!("Unknown screen action \"{other}\" - windows or capture.")),
        }
    }

    struct Win {
        hwnd: HWND,
        title: String,
        pid: u32,
        rect: RECT,
        minimized: bool,
    }

    fn visible_windows() -> Vec<Win> {
        unsafe extern "system" fn each(hwnd: HWND, list: LPARAM) -> i32 {
            let list = &mut *(list as *mut Vec<Win>);
            if IsWindowVisible(hwnd) == 0 {
                return 1;
            }
            let mut cloaked: u32 = 0;
            if DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED as u32, &mut cloaked as *mut u32 as *mut _, 4) == 0 && cloaked != 0 {
                return 1;
            }
            let length = GetWindowTextLengthW(hwnd);
            if length <= 0 {
                return 1;
            }
            let mut buffer = vec![0u16; length as usize + 1];
            let n = GetWindowTextW(hwnd, buffer.as_mut_ptr(), buffer.len() as i32);
            let title = String::from_utf16_lossy(&buffer[..n.max(0) as usize]);
            if title.trim().is_empty() {
                return 1;
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, &mut pid);
            list.push(Win { hwnd, title, pid, rect: frame(hwnd), minimized: IsIconic(hwnd) != 0 });
            1
        }
        let mut list: Vec<Win> = Vec::new();
        unsafe {
            EnumWindows(Some(each), &mut list as *mut Vec<Win> as LPARAM);
        }
        list
    }

    /// The frame Windows shows: without the invisible resize borders `GetWindowRect` includes.
    fn frame(hwnd: HWND) -> RECT {
        let mut rect = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        unsafe {
            if DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS as u32, &mut rect as *mut RECT as *mut _, std::mem::size_of::<RECT>() as u32) != 0 {
                GetWindowRect(hwnd, &mut rect);
            }
        }
        rect
    }

    fn windows_list() -> Vec<Value> {
        visible_windows()
            .iter()
            .map(|w| json!({ "title": w.title, "process": process_name(w.pid), "x": w.rect.left, "y": w.rect.top, "width": w.rect.right - w.rect.left, "height": w.rect.bottom - w.rect.top, "minimized": w.minimized }))
            .collect()
    }

    fn process_name(pid: u32) -> String {
        use windows_sys::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap.is_null() || snap as isize == -1 {
                return String::new();
            }
            let mut entry: PROCESSENTRY32W = std::mem::zeroed();
            entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            let mut name = String::new();
            if Process32FirstW(snap, &mut entry) != 0 {
                loop {
                    if entry.th32ProcessID == pid {
                        let end = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
                        name = String::from_utf16_lossy(&entry.szExeFile[..end]);
                        break;
                    }
                    if Process32NextW(snap, &mut entry) == 0 {
                        break;
                    }
                }
            }
            windows_sys::Win32::Foundation::CloseHandle(snap);
            name.trim_end_matches(".exe").trim_end_matches(".EXE").to_string()
        }
    }

    fn capture(r: &Value) -> Result<Value, String> {
        let out = r.get("out").and_then(Value::as_str).filter(|s| !s.is_empty()).ok_or("Say where to save the picture (out).")?;
        let wins = if r.get("window").is_some() { visible_windows() } else { Vec::new() };
        let (pixels, width, height, origin, window) = if let Some(wanted) = r.get("window").and_then(Value::as_str) {
            let titles: Vec<(isize, String)> = wins.iter().map(|w| (w.hwnd as isize, w.title.clone())).collect();
            let (handle, _) = pick_window(wanted, &titles)?;
            let win = wins.iter().find(|w| w.hwnd as isize == *handle).ok_or("The window went away.")?;
            if win.minimized {
                return Err(format!("\"{}\" is minimised - restore it first.", win.title));
            }
            let (pixels, width, height) = print_window(win.hwnd)?;
            (pixels, width, height, (win.rect.left, win.rect.top), Some(win))
        } else {
            let (x, y, w, h) = match r.get("region") {
                Some(region) => {
                    let n = |k: &str| region.get(k).and_then(Value::as_i64).map(|v| v as i32);
                    (n("x").ok_or("region.x")?, n("y").ok_or("region.y")?, n("width").ok_or("region.width")?, n("height").ok_or("region.height")?)
                }
                None => unsafe { (GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN), GetSystemMetrics(SM_CXVIRTUALSCREEN), GetSystemMetrics(SM_CYVIRTUALSCREEN)) },
            };
            let (pixels, width, height) = copy_screen(x, y, w, h)?;
            (pixels, width, height, (x, y), None)
        };
        let png = encode_png(width as u32, height as u32, &pixels)?;
        let path = Path::new(out);
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        std::fs::write(path, &png).map_err(|e| format!("Could not save {out}: {e}"))?;
        let want_elements = r.get("elements").and_then(Value::as_bool).unwrap_or(true);
        let (elements, problem) = match window {
            Some(win) if want_elements => match super::uia::controls(win.hwnd as isize, origin, (width, height)) {
                Ok(list) => (list, None),
                Err(e) => (Vec::new(), Some(e)),
            },
            _ => (Vec::new(), None),
        };
        Ok(json!({
            "ok": true,
            "path": out,
            "width": width,
            "height": height,
            "bytes": png.len(),
            "origin": { "x": origin.0, "y": origin.1 },
            "window": window.map(|w| json!({ "title": w.title, "process": process_name(w.pid) })),
            "elements": elements,
            "elementsProblem": problem,
        }))
    }

    fn dib(width: i32, height: i32) -> BITMAPINFO {
        let mut info: BITMAPINFO = unsafe { std::mem::zeroed() };
        info.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width,
            biHeight: -height,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB,
            biSizeImage: 0,
            biXPelsPerMeter: 0,
            biYPelsPerMeter: 0,
            biClrUsed: 0,
            biClrImportant: 0,
        };
        info
    }

    /// Draws into a 32-bit top-down bitmap, then returns its pixels as RGB.
    fn with_bitmap(width: i32, height: i32, draw: impl FnOnce(*mut core::ffi::c_void) -> bool) -> Result<Vec<u8>, String> {
        if width <= 0 || height <= 0 || width > MAX_SIDE || height > MAX_SIDE {
            return Err(format!("A {width}×{height} picture cannot be taken."));
        }
        unsafe {
            let screen = GetDC(std::ptr::null_mut());
            let memory = CreateCompatibleDC(screen);
            let info = dib(width, height);
            let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
            let bitmap = CreateDIBSection(screen, &info, DIB_RGB_COLORS, &mut bits, std::ptr::null_mut(), 0);
            if bitmap.is_null() || bits.is_null() {
                DeleteDC(memory);
                ReleaseDC(std::ptr::null_mut(), screen);
                return Err("Windows would not make a picture that size.".into());
            }
            let old = SelectObject(memory, bitmap);
            let drawn = draw(memory as *mut _);
            let bgra = std::slice::from_raw_parts(bits as *const u8, (width * height * 4) as usize);
            let mut rgb = Vec::with_capacity((width * height * 3) as usize);
            for px in bgra.chunks_exact(4) {
                rgb.extend_from_slice(&[px[2], px[1], px[0]]);
            }
            SelectObject(memory, old);
            DeleteObject(bitmap);
            DeleteDC(memory);
            ReleaseDC(std::ptr::null_mut(), screen);
            if !drawn {
                return Err("Windows would not draw the picture.".into());
            }
            Ok(rgb)
        }
    }

    fn print_window(hwnd: HWND) -> Result<(Vec<u8>, i32, i32), String> {
        let mut whole = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        unsafe { GetWindowRect(hwnd, &mut whole) };
        let shown = frame(hwnd);
        let (fw, fh) = (whole.right - whole.left, whole.bottom - whole.top);
        let full = with_bitmap(fw, fh, |dc| unsafe { PrintWindow(hwnd, dc as _, PW_RENDERFULLCONTENT) != 0 })?;
        // Cropped to what Windows shows.
        let (dx, dy) = ((shown.left - whole.left).max(0), (shown.top - whole.top).max(0));
        let (w, h) = ((shown.right - shown.left).min(fw - dx), (shown.bottom - shown.top).min(fh - dy));
        if w <= 0 || h <= 0 {
            return Ok((full, fw, fh));
        }
        let mut out = Vec::with_capacity((w * h * 3) as usize);
        for y in dy..dy + h {
            let start = ((y * fw + dx) * 3) as usize;
            out.extend_from_slice(&full[start..start + (w * 3) as usize]);
        }
        Ok((out, w, h))
    }

    fn copy_screen(x: i32, y: i32, w: i32, h: i32) -> Result<(Vec<u8>, i32, i32), String> {
        let pixels = with_bitmap(w, h, |dc| unsafe {
            let screen = GetDC(std::ptr::null_mut());
            let ok = BitBlt(dc as _, 0, 0, w, h, screen, x, y, SRCCOPY | CAPTUREBLT) != 0;
            ReleaseDC(std::ptr::null_mut(), screen);
            ok
        })?;
        Ok((pixels, w, h))
    }

}

/// The window's named controls - buttons, links, tabs, fields - with where each is in the picture.
#[cfg(windows)]
pub mod uia {
    use super::MAX_ELEMENTS;
    use serde_json::{json, Value};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
    use windows::Win32::UI::Accessibility::{
        CUIAutomation, IUIAutomation, TreeScope_Descendants, UIA_AutomationIdPropertyId, UIA_BoundingRectanglePropertyId, UIA_HelpTextPropertyId, UIA_IsOffscreenPropertyId, UIA_LocalizedControlTypePropertyId, UIA_NamePropertyId,
    };

    pub fn controls(hwnd: isize, origin: (i32, i32), size: (i32, i32)) -> Result<Vec<Value>, String> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let automation: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).map_err(|e| format!("UI Automation is not available: {e}"))?;
            // A browser view (WebView2, Chromium) builds its accessibility tree only once something asks for it, so the
            // first answer can be nearly empty: asked again after a moment.
            let mut list = read(&automation, hwnd, origin, size)?;
            for _ in 0..3 {
                if list.len() >= 8 {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(600));
                list = read(&automation, hwnd, origin, size)?;
            }
            Ok(list)
        }
    }

    unsafe fn read(automation: &IUIAutomation, hwnd: isize, origin: (i32, i32), size: (i32, i32)) -> Result<Vec<Value>, String> {
        let root = automation.ElementFromHandle(HWND(hwnd as *mut _)).map_err(|e| format!("The window's controls could not be read: {e}"))?;
        let cache = automation.CreateCacheRequest().map_err(|e| e.to_string())?;
        for property in [UIA_NamePropertyId, UIA_BoundingRectanglePropertyId, UIA_LocalizedControlTypePropertyId, UIA_IsOffscreenPropertyId, UIA_AutomationIdPropertyId, UIA_HelpTextPropertyId] {
            cache.AddProperty(property).map_err(|e| e.to_string())?;
        }
        let all = automation.CreateTrueCondition().map_err(|e| e.to_string())?;
        let found = root.FindAllBuildCache(TreeScope_Descendants, &all, &cache).map_err(|e| format!("The window's controls could not be read: {e}"))?;
        let count = found.Length().unwrap_or(0);
        let mut out: Vec<Value> = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for i in 0..count {
            if out.len() >= MAX_ELEMENTS {
                break;
            }
            let Ok(element) = found.GetElement(i) else { continue };
            let name = element.CachedName().map(|b| b.to_string()).unwrap_or_default();
            let help = element.CachedHelpText().map(|b| b.to_string()).unwrap_or_default();
            let label = if name.trim().is_empty() { help.trim().to_string() } else { name.trim().to_string() };
            if label.is_empty() || element.CachedIsOffscreen().map(|b| b.as_bool()).unwrap_or(false) {
                continue;
            }
            let Ok(rect) = element.CachedBoundingRectangle() else { continue };
            let (x0, y0) = ((rect.left - origin.0).max(0), (rect.top - origin.1).max(0));
            let (x1, y1) = ((rect.right - origin.0).min(size.0), (rect.bottom - origin.1).min(size.1));
            if x1 - x0 < 2 || y1 - y0 < 2 {
                continue;
            }
            let role = element.CachedLocalizedControlType().map(|b| b.to_string()).unwrap_or_default();
            if !seen.insert((label.clone(), role.clone(), x0, y0, x1, y1)) {
                continue;
            }
            let id = element.CachedAutomationId().map(|b| b.to_string()).unwrap_or_default();
            let mut entry = json!({ "name": label.chars().take(200).collect::<String>(), "role": role, "x": x0, "y": y0, "width": x1 - x0, "height": y1 - y0 });
            if !id.is_empty() {
                entry["id"] = json!(id);
            }
            if !help.is_empty() && help.trim() != label {
                entry["help"] = json!(help.chars().take(200).collect::<String>());
            }
            out.push(entry);
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn png_is_well_formed() {
        let (w, h) = (5u32, 3u32);
        let rgb: Vec<u8> = (0..(w * h * 3)).map(|i| (i * 7 % 251) as u8).collect();
        let png = encode_png(w, h, &rgb).unwrap();
        assert_eq!(&png[..8], &[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]);
        assert_eq!(&png[12..16], b"IHDR");
        assert_eq!(u32::from_be_bytes(png[16..20].try_into().unwrap()), 5);
        assert_eq!(u32::from_be_bytes(png[20..24].try_into().unwrap()), 3);
        // The IHDR CRC of a known header (checked against zlib's crc32).
        let crc = u32::from_be_bytes(png[29..33].try_into().unwrap());
        let mut c = flate2::Crc::new();
        c.update(&png[12..29]);
        assert_eq!(crc, c.sum());
        // The pixels come back out of IDAT exactly.
        let idat_len = u32::from_be_bytes(png[33..37].try_into().unwrap()) as usize;
        let mut raw = Vec::new();
        use std::io::Read;
        flate2::read::ZlibDecoder::new(&png[41..41 + idat_len]).read_to_end(&mut raw).unwrap();
        let stride = (w * 3) as usize;
        let mut prev = vec![0u8; stride];
        for y in 0..h as usize {
            let filter = raw[y * (stride + 1)];
            let line = &raw[y * (stride + 1) + 1..(y + 1) * (stride + 1)];
            let mut row = vec![0u8; stride];
            for x in 0..stride {
                let left = if x >= 3 { row[x - 3] } else { 0 };
                row[x] = match filter {
                    0 => line[x],
                    1 => line[x].wrapping_add(left),
                    2 => line[x].wrapping_add(prev[x]),
                    _ => panic!("filter {filter}"),
                };
            }
            assert_eq!(&row[..], &rgb[y * stride..(y + 1) * stride]);
            prev = row;
        }
    }

    #[test]
    fn a_window_is_named_exactly_or_without_doubt() {
        let titles = vec![(1, "Fire Code".to_string()), (2, "Demo alerts — Fire Code monitoring".to_string()), (3, "notes.txt - Notepad".to_string())];
        assert_eq!(pick_window("fire code", &titles).unwrap().0, 1);
        assert_eq!(pick_window("notepad", &titles).unwrap().0, 3);
        assert!(pick_window("code", &titles).unwrap_err().contains("Several"));
        assert!(pick_window("excel", &titles).unwrap_err().contains("No visible window"));
    }
}
