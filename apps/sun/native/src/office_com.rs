//! Late-bound COM for `fire-fs office` (office.rs): what PowerShell's `$app.Workbooks.Item(1).Name` did,
//! done directly through `IDispatch`.
//!
//! ## Why this exists
//!
//! The Excel and Outlook helper was a Windows PowerShell script, and on managed machines a long-running
//! `powershell.exe -ExecutionPolicy Bypass` reading stdin is exactly the shape security software flags.
//! The same calls are made here, in the helper Light Code already ships, with nothing compiled at run time
//! and no script on disk.
//!
//! ## What is kept from the script
//!
//! - Every call is late-bound by name (`GetIDsOfNames` + `Invoke`), as PowerShell's were, so nothing here
//!   depends on Office's type libraries or version.
//! - A COM failure carries its HRESULT - the innermost one, which for `DISP_E_EXCEPTION` is the scode in
//!   `EXCEPINFO` (Excel's own `0x800A03EC` and friends) - so the busy/disconnected rules and the advice keyed
//!   on codes work as they did.
//! - The busy filter (`IOleMessageFilter`): COM itself retries a call Office turns away while it is busy,
//!   for up to `PATIENCE_MS`, on a single-threaded apartment.

use std::ffi::c_void;
use std::mem::ManuallyDrop;

use windows::core::{Interface, BSTR, GUID, HRESULT, IUnknown, PCWSTR};
use windows::Win32::Foundation::VARIANT_BOOL;
use windows::Win32::System::Com::{
    CLSIDFromProgID, CoCreateInstance, CoInitializeEx, CoTaskMemFree, CreateBindCtx, GetRunningObjectTable, IDispatch,
    CLSCTX_LOCAL_SERVER, COINIT_APARTMENTTHREADED, DISPATCH_FLAGS, DISPATCH_METHOD, DISPATCH_PROPERTYGET,
    DISPATCH_PROPERTYPUT, DISPPARAMS, EXCEPINFO, SAFEARRAY, SAFEARRAYBOUND,
};
use windows::Win32::System::Ole::{
    GetActiveObject, IEnumVARIANT, SafeArrayCreate, SafeArrayGetDim, SafeArrayGetElement, SafeArrayGetLBound,
    SafeArrayGetUBound, SafeArrayPutElement, DISPID_NEWENUM, DISPID_PROPERTYPUT,
};
use windows::Win32::System::Variant::{
    VariantChangeType, VariantClear, VARENUM, VARIANT, VAR_CHANGE_FLAGS, VT_ARRAY, VT_BOOL, VT_BSTR, VT_BYREF, VT_CY,
    VT_DATE, VT_DECIMAL, VT_DISPATCH, VT_EMPTY, VT_ERROR, VT_I1, VT_I2, VT_I4, VT_I8, VT_INT, VT_NULL, VT_R4, VT_R8,
    VT_UI1, VT_UI2, VT_UI4, VT_UI8, VT_UINT, VT_UNKNOWN, VT_VARIANT,
};

/// How long one call may keep being turned away by a busy Office before COM reports it.
pub const PATIENCE_MS: u32 = 30_000;

/// `[System.Reflection.Missing]::Value`: an optional argument left out.
const DISP_E_PARAMNOTFOUND: i32 = 0x8002_0004u32 as i32;
const DISP_E_EXCEPTION: u32 = 0x8002_0009;
const LOCALE_USER_DEFAULT: u32 = 0x0400;

// ─── Failures ────────────────────────────────────────────────────────────────

/// A failure: a sentence for a person, or a COM error with its HRESULT.
#[derive(Debug, Clone)]
pub enum Fail {
    Msg(String),
    Com { hr: u32, text: String },
}

impl Fail {
    /// The HRESULT as the script printed it (`0x80010001`), or empty for a plain message.
    pub fn code(&self) -> String {
        match self {
            Fail::Com { hr, .. } => format!("0x{hr:08X}"),
            Fail::Msg(_) => String::new(),
        }
    }
    pub fn text(&self) -> String {
        match self {
            Fail::Msg(m) => m.clone(),
            Fail::Com { text, .. } => text.clone(),
        }
    }
}

impl From<String> for Fail {
    fn from(m: String) -> Self {
        Fail::Msg(m)
    }
}
impl From<&str> for Fail {
    fn from(m: &str) -> Self {
        Fail::Msg(m.to_string())
    }
}
impl From<windows::core::Error> for Fail {
    fn from(e: windows::core::Error) -> Self {
        Fail::Com { hr: e.code().0 as u32, text: e.message() }
    }
}

pub type R<T> = Result<T, Fail>;

// ─── Values ──────────────────────────────────────────────────────────────────

/// A VARIANT as Rust sees it.
#[derive(Clone)]
pub enum Var {
    Empty,
    Null,
    Bool(bool),
    Int(i64),
    Num(f64),
    Str(String),
    /// An OLE automation date: days since 1899-12-30, local time.
    Date(f64),
    /// VT_ERROR: Excel's `#DIV/0!` and friends arrive this way.
    Error(i32),
    Obj(Disp),
    /// A two-dimensional array, rows of columns (Excel's Value2 and Formula over a block).
    Grid(Vec<Vec<Var>>),
    /// A one-dimensional array.
    List(Vec<Var>),
    /// An optional argument left out.
    Missing,
    #[allow(dead_code)]
    Other(u16),
}

impl Var {
    pub fn is_null(&self) -> bool {
        matches!(self, Var::Empty | Var::Null)
    }
    /// What PowerShell's `[string]` cast gave.
    pub fn text(&self) -> String {
        match self {
            Var::Empty | Var::Null | Var::Missing | Var::Other(_) | Var::Obj(_) => String::new(),
            Var::Bool(b) => if *b { "True".into() } else { "False".into() },
            Var::Int(i) => i.to_string(),
            Var::Num(n) => num_text(*n),
            Var::Str(s) => s.clone(),
            Var::Date(d) => ole_date_text(*d),
            Var::Error(e) => e.to_string(),
            Var::Grid(rows) => rows.iter().flatten().map(Var::text).collect::<Vec<_>>().join(" "),
            Var::List(items) => items.iter().map(Var::text).collect::<Vec<_>>().join(" "),
        }
    }
    pub fn int(&self) -> Option<i64> {
        match self {
            Var::Int(i) => Some(*i),
            Var::Num(n) => Some(*n as i64),
            Var::Bool(b) => Some(if *b { -1 } else { 0 }),
            Var::Str(s) => s.trim().parse::<f64>().ok().map(|n| n as i64),
            _ => None,
        }
    }
    pub fn num(&self) -> Option<f64> {
        match self {
            Var::Int(i) => Some(*i as f64),
            Var::Num(n) | Var::Date(n) => Some(*n),
            Var::Str(s) => s.trim().parse::<f64>().ok(),
            _ => None,
        }
    }
    pub fn truthy(&self) -> bool {
        match self {
            Var::Bool(b) => *b,
            Var::Int(i) => *i != 0,
            Var::Num(n) => *n != 0.0,
            Var::Str(s) => !s.is_empty(),
            Var::Obj(_) | Var::Grid(_) | Var::List(_) | Var::Date(_) => true,
            _ => false,
        }
    }
}

/// `[string]` of a double: whole numbers without a decimal point, as PowerShell printed them.
pub fn num_text(n: f64) -> String {
    if n.fract() == 0.0 && n.abs() < 1e15 {
        format!("{}", n as i64)
    } else {
        format!("{n}")
    }
}

/// An OLE date as `yyyy-MM-ddTHH:mm:ss` (PowerShell's `ToString('s')`), in the same local time it holds.
pub fn ole_date_text(d: f64) -> String {
    let (y, mo, da, h, mi, s) = ole_date_parts(d);
    format!("{y:04}-{mo:02}-{da:02}T{h:02}:{mi:02}:{s:02}")
}

/// An OLE automation date split into its parts. Days are counted from 1899-12-30; a negative date's
/// fraction runs the other way (it is the time of that day, not an offset), which is why it is taken apart
/// rather than added.
pub fn ole_date_parts(d: f64) -> (i64, u32, u32, u32, u32, u32) {
    let days = d.trunc() as i64;
    let mut secs = ((d.fract().abs()) * 86_400.0).round() as i64;
    let mut day = days;
    if secs >= 86_400 {
        secs -= 86_400;
        day += if d < 0.0 { -1 } else { 1 };
    }
    // 1899-12-30 is day 693_594 counted from 0001-01-01 in the proleptic Gregorian calendar used below.
    let (y, m, dd) = civil_from_days(day - 25_569 + 719_468 - 719_468);
    (y, m, dd, (secs / 3600) as u32, ((secs % 3600) / 60) as u32, (secs % 60) as u32)
}

/// Days since 1970-01-01 to (year, month, day). Howard Hinnant's algorithm.
pub fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

/// (year, month, day) to days since 1970-01-01.
pub fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m = m as u64;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d as u64 - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe as i64 - 719_468
}

// ─── VARIANT conversion ──────────────────────────────────────────────────────

/// A VARIANT this side owns, cleared when dropped. Transparent, because a slice of these is handed to
/// `Invoke` as a slice of VARIANTs.
#[repr(transparent)]
pub struct Owned(pub VARIANT);
impl Drop for Owned {
    fn drop(&mut self) {
        unsafe {
            let _ = VariantClear(&mut self.0);
        }
    }
}

fn vt(v: &VARIANT) -> VARENUM {
    unsafe { v.Anonymous.Anonymous.vt }
}

fn variant_of(vt_: VARENUM, fill: impl FnOnce(&mut VARIANT)) -> VARIANT {
    let mut v = VARIANT::default();
    unsafe {
        (*v.Anonymous.Anonymous).vt = vt_;
    }
    fill(&mut v);
    v
}

/// A Rust value as an owned VARIANT, for an argument or a property put.
pub fn to_variant(value: &Var) -> R<Owned> {
    let v = unsafe {
        match value {
            Var::Empty => VARIANT::default(),
            Var::Null => variant_of(VT_NULL, |_| {}),
            Var::Bool(b) => variant_of(VT_BOOL, |v| (*v.Anonymous.Anonymous).Anonymous.boolVal = VARIANT_BOOL(if *b { -1 } else { 0 })),
            Var::Int(i) => {
                if let Ok(small) = i32::try_from(*i) {
                    variant_of(VT_I4, |v| (*v.Anonymous.Anonymous).Anonymous.lVal = small)
                } else {
                    variant_of(VT_R8, |v| (*v.Anonymous.Anonymous).Anonymous.dblVal = *i as f64)
                }
            }
            Var::Num(n) => variant_of(VT_R8, |v| (*v.Anonymous.Anonymous).Anonymous.dblVal = *n),
            Var::Date(d) => variant_of(VT_DATE, |v| (*v.Anonymous.Anonymous).Anonymous.date = *d),
            Var::Str(s) => variant_of(VT_BSTR, |v| (*v.Anonymous.Anonymous).Anonymous.bstrVal = ManuallyDrop::new(BSTR::from(s.as_str()))),
            Var::Error(e) => variant_of(VT_ERROR, |v| (*v.Anonymous.Anonymous).Anonymous.scode = *e),
            Var::Missing => variant_of(VT_ERROR, |v| (*v.Anonymous.Anonymous).Anonymous.scode = DISP_E_PARAMNOTFOUND),
            Var::Obj(d) => variant_of(VT_DISPATCH, |v| (*v.Anonymous.Anonymous).Anonymous.pdispVal = ManuallyDrop::new(Some(d.0.clone()))),
            Var::Grid(rows) => {
                let height = rows.len() as u32;
                let width = rows.first().map(|r| r.len()).unwrap_or(0) as u32;
                // Rows are the first dimension, columns the second, in the bounds and in every index - measured: the
                // "right-most first" order some documentation gives is refused with DISP_E_BADINDEX.
                let bounds = [SAFEARRAYBOUND { cElements: height, lLbound: 1 }, SAFEARRAYBOUND { cElements: width, lLbound: 1 }];
                let psa = SafeArrayCreate(VT_VARIANT, 2, bounds.as_ptr());
                if psa.is_null() {
                    return Err("Could not make an array to hand to Office.".into());
                }
                for (r, row) in rows.iter().enumerate() {
                    for (c, cell) in row.iter().enumerate() {
                        let item = to_variant(cell)?;
                        let indices = [(r + 1) as i32, (c + 1) as i32];
                        SafeArrayPutElement(psa, indices.as_ptr(), &item.0 as *const VARIANT as *const c_void)?;
                    }
                }
                variant_of(VARENUM(VT_ARRAY.0 | VT_VARIANT.0), |v| (*v.Anonymous.Anonymous).Anonymous.parray = psa)
            }
            Var::List(items) => {
                let bounds = [SAFEARRAYBOUND { cElements: items.len() as u32, lLbound: 0 }];
                let psa = SafeArrayCreate(VT_VARIANT, 1, bounds.as_ptr());
                if psa.is_null() {
                    return Err("Could not make an array to hand to Office.".into());
                }
                for (i, cell) in items.iter().enumerate() {
                    let item = to_variant(cell)?;
                    let index = [i as i32];
                    SafeArrayPutElement(psa, index.as_ptr(), &item.0 as *const VARIANT as *const c_void)?;
                }
                variant_of(VARENUM(VT_ARRAY.0 | VT_VARIANT.0), |v| (*v.Anonymous.Anonymous).Anonymous.parray = psa)
            }
            Var::Other(_) => VARIANT::default(),
        }
    };
    Ok(Owned(v))
}

/// A VARIANT read into a Rust value. Arrays of VARIANT (all Office hands back) become `Grid` or `List`.
pub fn from_variant(v: &VARIANT) -> Var {
    unsafe {
        let kind = vt(v);
        let inner = &v.Anonymous.Anonymous.Anonymous;
        if kind.0 & VT_BYREF.0 != 0 {
            if kind.0 == (VT_BYREF.0 | VT_VARIANT.0) && !inner.pvarVal.is_null() {
                return from_variant(&*inner.pvarVal);
            }
            return Var::Other(kind.0);
        }
        if kind.0 & VT_ARRAY.0 != 0 {
            return from_array(inner.parray);
        }
        match kind {
            VT_EMPTY => Var::Empty,
            VT_NULL => Var::Null,
            VT_I1 => Var::Int(inner.cVal as i64),
            VT_I2 => Var::Int(inner.iVal as i64),
            VT_I4 | VT_INT => Var::Int(inner.lVal as i64),
            VT_I8 => Var::Int(inner.llVal),
            VT_UI1 => Var::Int(inner.bVal as i64),
            VT_UI2 => Var::Int(inner.uiVal as i64),
            VT_UI4 | VT_UINT => Var::Int(inner.ulVal as i64),
            VT_UI8 => Var::Int(inner.ullVal as i64),
            VT_R4 => Var::Num(inner.fltVal as f64),
            VT_R8 => Var::Num(inner.dblVal),
            VT_CY => Var::Num(inner.cyVal.int64 as f64 / 10_000.0),
            VT_DATE => Var::Date(inner.date),
            VT_BOOL => Var::Bool(inner.boolVal.0 != 0),
            VT_BSTR => Var::Str(inner.bstrVal.to_string()),
            VT_ERROR => Var::Error(inner.scode),
            VT_DISPATCH => match &*inner.pdispVal {
                Some(d) => Var::Obj(Disp(d.clone())),
                None => Var::Null,
            },
            VT_UNKNOWN => match &*inner.punkVal {
                Some(u) => match u.cast::<IDispatch>() {
                    Ok(d) => Var::Obj(Disp(d)),
                    Err(_) => Var::Other(kind.0),
                },
                None => Var::Null,
            },
            VT_DECIMAL => {
                let mut out = VARIANT::default();
                if VariantChangeType(&mut out, v, VAR_CHANGE_FLAGS(0), VT_R8).is_ok() {
                    let n = out.Anonymous.Anonymous.Anonymous.dblVal;
                    let _ = VariantClear(&mut out);
                    Var::Num(n)
                } else {
                    Var::Other(kind.0)
                }
            }
            other => Var::Other(other.0),
        }
    }
}

unsafe fn from_array(psa: *mut SAFEARRAY) -> Var {
    if psa.is_null() {
        return Var::Null;
    }
    let dims = SafeArrayGetDim(psa);
    let bound = |d: u32| -> Option<(i32, i32)> { Some((SafeArrayGetLBound(psa, d).ok()?, SafeArrayGetUBound(psa, d).ok()?)) };
    let read = |indices: &[i32]| -> Var {
        let mut cell = VARIANT::default();
        if SafeArrayGetElement(psa, indices.as_ptr(), &mut cell as *mut VARIANT as *mut c_void).is_err() {
            return Var::Empty;
        }
        let value = from_variant(&cell);
        let _ = VariantClear(&mut cell);
        value
    };
    match dims {
        1 => {
            let Some((lo, hi)) = bound(1) else { return Var::List(Vec::new()) };
            Var::List((lo..=hi).map(|i| read(&[i])).collect())
        }
        2 => {
            let (Some((r0, r1)), Some((c0, c1))) = (bound(1), bound(2)) else { return Var::Grid(Vec::new()) };
            let mut rows = Vec::with_capacity((r1 - r0 + 1).max(0) as usize);
            for r in r0..=r1 {
                // Row first, as written (see `to_variant`).
                rows.push((c0..=c1).map(|c| read(&[r, c])).collect());
            }
            Var::Grid(rows)
        }
        _ => Var::Other(VT_ARRAY.0),
    }
}

// ─── IDispatch ───────────────────────────────────────────────────────────────

/// An Office object reached by name, as PowerShell reached it.
#[derive(Clone)]
pub struct Disp(pub IDispatch);

impl Disp {
    fn dispid(&self, name: &str) -> R<i32> {
        let wide: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
        let names = [PCWSTR(wide.as_ptr())];
        let mut id = 0i32;
        unsafe { self.0.GetIDsOfNames(&GUID::zeroed(), names.as_ptr(), 1, LOCALE_USER_DEFAULT, &mut id) }.map_err(|e| Fail::Com {
            hr: e.code().0 as u32,
            text: format!("The object has no member named {name} ({})", e.message()),
        })?;
        Ok(id)
    }

    fn invoke_id(&self, id: i32, name: &str, flags: DISPATCH_FLAGS, args: &[Var], put: bool) -> R<Var> {
        Ok(from_variant(&self.invoke_raw(id, name, flags, args, put)?.0))
    }

    fn invoke_raw(&self, id: i32, name: &str, flags: DISPATCH_FLAGS, args: &[Var], put: bool) -> R<Owned> {
        // DISPPARAMS holds the arguments last first.
        let mut owned: Vec<Owned> = Vec::with_capacity(args.len());
        for a in args.iter().rev() {
            owned.push(to_variant(a)?);
        }
        // `Owned` is a single VARIANT, so a slice of them is a slice of VARIANTs.
        let mut put_id = DISPID_PROPERTYPUT;
        let params = DISPPARAMS {
            rgvarg: if owned.is_empty() { std::ptr::null_mut() } else { owned.as_mut_ptr() as *mut VARIANT },
            rgdispidNamedArgs: if put { &mut put_id } else { std::ptr::null_mut() },
            cArgs: owned.len() as u32,
            cNamedArgs: if put { 1 } else { 0 },
        };
        let mut result = VARIANT::default();
        let mut excep = EXCEPINFO::default();
        let outcome = unsafe {
            self.0.Invoke(id, &GUID::zeroed(), LOCALE_USER_DEFAULT, flags, &params, Some(&mut result), Some(&mut excep), None)
        };
        let result = Owned(result);
        match outcome {
            Ok(()) => Ok(result),
            Err(e) => {
                let mut hr = e.code().0 as u32;
                let mut text = e.message();
                unsafe {
                    if hr == DISP_E_EXCEPTION {
                        if let Some(fill) = excep.pfnDeferredFillIn {
                            let _ = fill(&mut excep);
                        }
                        let description = ManuallyDrop::take(&mut excep.bstrDescription).to_string();
                        drop(ManuallyDrop::take(&mut excep.bstrSource));
                        drop(ManuallyDrop::take(&mut excep.bstrHelpFile));
                        if excep.scode != 0 {
                            hr = excep.scode as u32;
                        }
                        if !description.trim().is_empty() {
                            text = description.trim().to_string();
                        }
                    }
                }
                if text.trim().is_empty() {
                    text = format!("{name} failed (0x{hr:08X}).");
                }
                Err(Fail::Com { hr, text })
            }
        }
    }

    /// A property, or a method called with arguments - PowerShell asked both ways at once, as this does.
    pub fn call(&self, name: &str, args: &[Var]) -> R<Var> {
        let id = self.dispid(name)?;
        self.invoke_id(id, name, DISPATCH_FLAGS(DISPATCH_METHOD.0 | DISPATCH_PROPERTYGET.0), args, false)
    }
    pub fn get(&self, name: &str) -> R<Var> {
        self.call(name, &[])
    }
    /// `$object.Name = value`.
    pub fn put(&self, name: &str, value: Var) -> R<()> {
        let id = self.dispid(name)?;
        self.invoke_id(id, name, DISPATCH_PROPERTYPUT, &[value], true).map(|_| ())
    }
    /// A property or method result that must be an object.
    pub fn obj(&self, name: &str) -> R<Disp> {
        self.obj_with(name, &[])
    }
    pub fn obj_with(&self, name: &str, args: &[Var]) -> R<Disp> {
        match self.call(name, args)? {
            Var::Obj(d) => Ok(d),
            _ => Err(Fail::Msg(format!("{name} gave nothing back."))),
        }
    }
    /// An object, or None when Office answered with nothing.
    pub fn maybe_obj(&self, name: &str) -> R<Option<Disp>> {
        Ok(match self.get(name)? {
            Var::Obj(d) => Some(d),
            _ => None,
        })
    }
    pub fn str(&self, name: &str) -> R<String> {
        Ok(self.get(name)?.text())
    }
    pub fn str_with(&self, name: &str, args: &[Var]) -> R<String> {
        Ok(self.call(name, args)?.text())
    }
    pub fn int(&self, name: &str) -> R<i64> {
        let v = self.get(name)?;
        v.int().ok_or_else(|| Fail::Msg(format!("{name} is not a number.")))
    }
    pub fn num(&self, name: &str) -> R<f64> {
        let v = self.get(name)?;
        v.num().ok_or_else(|| Fail::Msg(format!("{name} is not a number.")))
    }
    pub fn flag(&self, name: &str) -> R<bool> {
        Ok(self.get(name)?.truthy())
    }
    pub fn count(&self) -> R<i64> {
        self.int("Count")
    }
    /// `$collection.Item(i)`, one-based as Office counts.
    pub fn item(&self, index: i64) -> R<Disp> {
        self.obj_with("Item", &[Var::Int(index)])
    }
    /// `$object.Address($false, $false)`.
    pub fn address(&self) -> R<String> {
        self.str_with("Address", &[Var::Bool(false), Var::Bool(false)])
    }
    /// `foreach ($x in $collection)`: everything `_NewEnum` hands back, in order.
    pub fn each(&self) -> R<Vec<Disp>> {
        Ok(self.each_value()?.into_iter().filter_map(|v| if let Var::Obj(d) = v { Some(d) } else { None }).collect())
    }
    pub fn each_value(&self) -> R<Vec<Var>> {
        // The enumerator comes back as a plain IUnknown (IEnumVARIANT is not an IDispatch), so it is read
        // straight off the VARIANT rather than through `from_variant`.
        let enumerator = self.invoke_raw(DISPID_NEWENUM, "_NewEnum", DISPATCH_FLAGS(DISPATCH_METHOD.0 | DISPATCH_PROPERTYGET.0), &[], false)?;
        let unknown: IUnknown = unsafe {
            let inner = &enumerator.0.Anonymous.Anonymous.Anonymous;
            match vt(&enumerator.0) {
                VT_UNKNOWN => (*inner.punkVal).clone(),
                VT_DISPATCH => (*inner.pdispVal).as_ref().and_then(|d| d.cast::<IUnknown>().ok()),
                _ => None,
            }
        }
        .ok_or_else(|| Fail::Msg("The collection cannot be enumerated.".into()))?;
        let walker: IEnumVARIANT = unknown.cast()?;
        let mut out = Vec::new();
        loop {
            let mut one = [VARIANT::default()];
            let mut fetched = 0u32;
            let hr = unsafe { walker.Next(&mut one, &mut fetched) };
            if hr != HRESULT(0) || fetched == 0 {
                break;
            }
            let held = Owned(std::mem::take(&mut one[0]));
            out.push(from_variant(&held.0));
        }
        Ok(out)
    }
}

// ─── Reaching Office ─────────────────────────────────────────────────────────

/// The single-threaded apartment the busy filter needs, and the filter itself. Called once at start.
pub fn start() -> bool {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        register_busy_filter()
    }
}

fn clsid(prog_id: &str) -> R<GUID> {
    let wide: Vec<u16> = prog_id.encode_utf16().chain(std::iter::once(0)).collect();
    Ok(unsafe { CLSIDFromProgID(PCWSTR(wide.as_ptr())) }?)
}

/// `Marshal::GetActiveObject`: the application registered as running, if it is.
pub fn active_object(prog_id: &str) -> R<Disp> {
    let id = clsid(prog_id)?;
    let mut unknown: Option<IUnknown> = None;
    unsafe { GetActiveObject(&id, None, &mut unknown) }?;
    let unknown = unknown.ok_or_else(|| Fail::Msg(format!("{prog_id} is not running.")))?;
    Ok(Disp(unknown.cast()?))
}

/// `New-Object -ComObject`: starts the application. Only office.rs's `start_excel` may call this.
pub fn create_object(prog_id: &str) -> R<Disp> {
    let id = clsid(prog_id)?;
    let d: IDispatch = unsafe { CoCreateInstance(&id, None, CLSCTX_LOCAL_SERVER) }?;
    Ok(Disp(d))
}

/// Every name in the Running Object Table, with the object behind it when it can be had.
pub fn running_objects() -> R<Vec<(String, Option<Disp>)>> {
    let mut found = Vec::new();
    unsafe {
        let table = GetRunningObjectTable(0)?;
        let context = CreateBindCtx(0)?;
        let monikers = table.EnumRunning()?;
        let _ = monikers.Reset();
        loop {
            let mut one = [None];
            let mut fetched = 0u32;
            if monikers.Next(&mut one, Some(&mut fetched)) != HRESULT(0) || fetched == 0 {
                break;
            }
            let Some(moniker) = one[0].take() else { continue };
            let name = match moniker.GetDisplayName(&context, None) {
                Ok(p) => {
                    let text = p.to_string().unwrap_or_default();
                    CoTaskMemFree(Some(p.0 as *const c_void));
                    text
                }
                Err(_) => continue,
            };
            found.push((name, Some(moniker)));
        }
        Ok(found
            .into_iter()
            .map(|(name, moniker)| {
                let object = moniker.and_then(|m| table.GetObject(&m).ok()).and_then(|u| u.cast::<IDispatch>().ok()).map(Disp);
                (name, object)
            })
            .collect())
    }
}

/// Just the names, for the diagnosis.
pub fn running_object_names() -> Vec<String> {
    running_object_names_only().unwrap_or_default()
}

fn running_object_names_only() -> R<Vec<String>> {
    let mut names = Vec::new();
    unsafe {
        let table = GetRunningObjectTable(0)?;
        let context = CreateBindCtx(0)?;
        let monikers = table.EnumRunning()?;
        let _ = monikers.Reset();
        loop {
            let mut one = [None];
            let mut fetched = 0u32;
            if monikers.Next(&mut one, Some(&mut fetched)) != HRESULT(0) || fetched == 0 {
                break;
            }
            let Some(moniker) = one[0].take() else { continue };
            if let Ok(p) = moniker.GetDisplayName(&context, None) {
                names.push(p.to_string().unwrap_or_default());
                CoTaskMemFree(Some(p.0 as *const c_void));
            }
        }
    }
    Ok(names)
}

// ─── Every Excel window's object model ───────────────────────────────────────

#[link(name = "oleacc")]
extern "system" {
    fn AccessibleObjectFromWindow(hwnd: isize, id: u32, riid: *const GUID, out: *mut *mut c_void) -> i32;
}

/// The workbook pane of every top-level Excel window, asked for its native object model
/// (`XLMAIN > XLDESK > EXCEL7`, `OBJID_NATIVEOM`). It finds instances the ROT never registered.
pub fn excel_window_panes() -> Vec<Disp> {
    use windows_sys::core::BOOL;
    use windows_sys::Win32::Foundation::{HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{EnumWindows, FindWindowExW, GetClassNameW};

    unsafe extern "system" fn each(hwnd: HWND, list: LPARAM) -> BOOL {
        let mut name = [0u16; 64];
        let n = GetClassNameW(hwnd, name.as_mut_ptr(), name.len() as i32);
        if n > 0 && String::from_utf16_lossy(&name[..n as usize]) == "XLMAIN" {
            (*(list as *mut Vec<HWND>)).push(hwnd);
        }
        1
    }
    let wide = |s: &str| -> Vec<u16> { s.encode_utf16().chain(std::iter::once(0)).collect() };
    let desk_class = wide("XLDESK");
    let pane_class = wide("EXCEL7");
    let mut tops: Vec<HWND> = Vec::new();
    let mut found = Vec::new();
    unsafe {
        EnumWindows(Some(each), &mut tops as *mut Vec<HWND> as LPARAM);
        for top in tops {
            let desk = FindWindowExW(top, std::ptr::null_mut(), desk_class.as_ptr(), std::ptr::null());
            if desk.is_null() {
                continue;
            }
            let pane = FindWindowExW(desk, std::ptr::null_mut(), pane_class.as_ptr(), std::ptr::null());
            if pane.is_null() {
                continue;
            }
            let mut raw: *mut c_void = std::ptr::null_mut();
            if AccessibleObjectFromWindow(pane as isize, 0xFFFF_FFF0, &IDispatch::IID, &mut raw) == 0 && !raw.is_null() {
                found.push(Disp(IDispatch::from_raw(raw)));
            }
        }
    }
    found
}

/// Titles of every top-level Excel window, for the diagnosis.
pub fn excel_window_titles() -> Vec<String> {
    use windows_sys::core::BOOL;
    use windows_sys::Win32::Foundation::{HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{EnumWindows, GetClassNameW, GetWindowTextW};

    unsafe extern "system" fn each(hwnd: HWND, list: LPARAM) -> BOOL {
        let mut name = [0u16; 64];
        let n = GetClassNameW(hwnd, name.as_mut_ptr(), name.len() as i32);
        if n > 0 && String::from_utf16_lossy(&name[..n as usize]) == "XLMAIN" {
            let mut title = [0u16; 512];
            let t = GetWindowTextW(hwnd, title.as_mut_ptr(), title.len() as i32);
            if t > 0 {
                (*(list as *mut Vec<String>)).push(String::from_utf16_lossy(&title[..t as usize]));
            }
        }
        1
    }
    let mut titles: Vec<String> = Vec::new();
    unsafe {
        EnumWindows(Some(each), &mut titles as *mut Vec<String> as LPARAM);
    }
    titles
}

/// How many processes with this image name are running (`EXCEL.EXE`, `OUTLOOK.EXE`), case ignored.
pub fn process_count(image: &str) -> usize {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
    let wanted = image.to_ascii_lowercase();
    let mut count = 0;
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == INVALID_HANDLE_VALUE {
            return 0;
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut ok = Process32FirstW(snap, &mut entry);
        while ok != 0 {
            let len = entry.szExeFile.iter().position(|c| *c == 0).unwrap_or(entry.szExeFile.len());
            if String::from_utf16_lossy(&entry.szExeFile[..len]).to_ascii_lowercase() == wanted {
                count += 1;
            }
            ok = Process32NextW(snap, &mut entry);
        }
        CloseHandle(snap);
    }
    count
}

/// Whether this process runs elevated - a mismatch with Office's level is invisible from inside.
pub fn elevated() -> Option<bool> {
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::Security::{GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY};
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
    unsafe {
        let mut token: HANDLE = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return None;
        }
        let mut elevation = TOKEN_ELEVATION { TokenIsElevated: 0 };
        let mut size = 0u32;
        let ok = GetTokenInformation(token, TokenElevation, &mut elevation as *mut _ as *mut c_void, std::mem::size_of::<TOKEN_ELEVATION>() as u32, &mut size);
        CloseHandle(token);
        if ok == 0 {
            None
        } else {
            Some(elevation.TokenIsElevated != 0)
        }
    }
}

// ─── The busy filter ─────────────────────────────────────────────────────────

/// `IOleMessageFilter`, written out by hand: a static object with a static table of six functions.
/// It is never freed because it lives as long as the process.
#[repr(C)]
struct FilterVtbl {
    query_interface: unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> HRESULT,
    add_ref: unsafe extern "system" fn(*mut c_void) -> u32,
    release: unsafe extern "system" fn(*mut c_void) -> u32,
    handle_in_coming_call: unsafe extern "system" fn(*mut c_void, u32, *mut c_void, u32, *const c_void) -> u32,
    retry_rejected_call: unsafe extern "system" fn(*mut c_void, *mut c_void, u32, u32) -> u32,
    message_pending: unsafe extern "system" fn(*mut c_void, *mut c_void, u32, u32) -> u32,
}

#[repr(C)]
struct Filter {
    vtbl: &'static FilterVtbl,
}

const IID_IUNKNOWN: GUID = GUID::from_u128(0x00000000_0000_0000_c000_000000000046);
const IID_IMESSAGEFILTER: GUID = GUID::from_u128(0x00000016_0000_0000_c000_000000000046);

unsafe extern "system" fn filter_query(this: *mut c_void, iid: *const GUID, out: *mut *mut c_void) -> HRESULT {
    if !iid.is_null() && (*iid == IID_IUNKNOWN || *iid == IID_IMESSAGEFILTER) {
        *out = this;
        HRESULT(0)
    } else {
        *out = std::ptr::null_mut();
        HRESULT(0x8000_4002u32 as i32)
    }
}
unsafe extern "system" fn filter_add_ref(_: *mut c_void) -> u32 {
    1
}
unsafe extern "system" fn filter_release(_: *mut c_void) -> u32 {
    1
}
/// SERVERCALL_ISHANDLED: this process never receives calls, but must answer.
unsafe extern "system" fn filter_incoming(_: *mut c_void, _: u32, _: *mut c_void, _: u32, _: *const c_void) -> u32 {
    0
}
/// 2 = SERVERCALL_RETRYLATER, 1 = SERVERCALL_REJECTED: both are Office saying "not now". A delay retries
/// after that many milliseconds; -1 gives up and fails the call.
unsafe extern "system" fn filter_retry(_: *mut c_void, _: *mut c_void, tick: u32, reject: u32) -> u32 {
    if (reject == 2 || reject == 1) && tick < PATIENCE_MS {
        250
    } else {
        u32::MAX
    }
}
/// PENDINGMSG_WAITDEFPROCESS.
unsafe extern "system" fn filter_pending(_: *mut c_void, _: *mut c_void, _: u32, _: u32) -> u32 {
    2
}

static FILTER_VTBL: FilterVtbl = FilterVtbl {
    query_interface: filter_query,
    add_ref: filter_add_ref,
    release: filter_release,
    handle_in_coming_call: filter_incoming,
    retry_rejected_call: filter_retry,
    message_pending: filter_pending,
};
static BUSY_FILTER: Filter = Filter { vtbl: &FILTER_VTBL };

#[link(name = "ole32")]
extern "system" {
    fn CoRegisterMessageFilter(filter: *mut c_void, previous: *mut *mut c_void) -> HRESULT;
}

unsafe fn register_busy_filter() -> bool {
    let mut previous: *mut c_void = std::ptr::null_mut();
    CoRegisterMessageFilter(&BUSY_FILTER as *const Filter as *mut c_void, &mut previous) == HRESULT(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ole_dates_read_as_the_day_and_time_they_hold() {
        // 45658.75 is 2025-01-01 18:00.
        assert_eq!(ole_date_text(45658.75), "2025-01-01T18:00:00");
        assert_eq!(ole_date_text(2.0), "1900-01-01T00:00:00");
        assert_eq!(days_from_civil(1970, 1, 1), 0);
        assert_eq!(civil_from_days(days_from_civil(2026, 12, 17)), (2026, 12, 17));
    }

    #[test]
    fn a_block_goes_into_an_array_and_comes_back_in_the_same_shape() {
        let grid = Var::Grid(vec![
            vec![Var::Str("a".into()), Var::Int(1), Var::Num(1.5)],
            vec![Var::Str("b".into()), Var::Int(2), Var::Empty],
        ]);
        let owned = to_variant(&grid).expect("array made");
        match from_variant(&owned.0) {
            Var::Grid(rows) => {
                assert_eq!(rows.len(), 2);
                assert_eq!(rows[0].len(), 3);
                assert_eq!(rows[0][0].text(), "a");
                assert_eq!(rows[1][1].text(), "2");
                assert_eq!(rows[0][2].text(), "1.5");
            }
            _ => panic!("not a grid"),
        }
    }

    #[test]
    fn numbers_print_as_powershell_printed_them() {
        assert_eq!(num_text(5.0), "5");
        assert_eq!(num_text(0.25), "0.25");
        assert_eq!(Var::Bool(true).text(), "True");
    }
}
