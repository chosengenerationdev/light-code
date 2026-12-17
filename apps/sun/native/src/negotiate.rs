//! `fire-fs` op `negotiate`: one HTTP request with Kerberos/NTLM ("Negotiate") as the signed-in Windows
//! user, for `http_request` with `auth: negotiate` (platform/node/negotiateHttp.ts).
//!
//! Node has no Negotiate - it needs SSPI, which only the operating system has. This went through Windows
//! PowerShell's .NET HttpClient until the user asked for no PowerShell at all (it raised security alerts on
//! managed machines). WinHTTP, Windows' own HTTP stack, does the same: SPNEGO and the NTLM handshake on one
//! connection, Kerberos tickets from the logon session, server trust from the Windows certificate store, a
//! client certificate from a .pfx, and Windows' own proxy settings unless Settings -> Network names one.
//!
//! It remains invariant 2's recorded exception (CLAUDE.md): the one route out besides `HttpClient`, and only
//! for this. The request arrives as JSON on stdin; nothing in it becomes a command line.

use serde_json::{json, Map, Value};

pub fn run(r: &Value) -> Result<Value, String> {
    #[cfg(windows)]
    {
        Ok(match send(r) {
            Ok(answer) => answer,
            Err(e) => json!({ "error": e }),
        })
    }
    #[cfg(not(windows))]
    {
        let _ = r;
        Err("Negotiate is Windows only.".into())
    }
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Base64 for the body, which may be any bytes.
pub fn base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
        out.push(ALPHABET[(n >> 18) as usize & 63] as char);
        out.push(ALPHABET[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { ALPHABET[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { ALPHABET[n as usize & 63] as char } else { '=' });
    }
    out
}

#[cfg(windows)]
struct Handle(*mut std::ffi::c_void);
#[cfg(windows)]
impl Drop for Handle {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                windows_sys::Win32::Networking::WinHttp::WinHttpCloseHandle(self.0);
            }
        }
    }
}

/// The last WinHTTP failure as a sentence, from winhttp.dll's own message table.
#[cfg(windows)]
fn last_error(what: &str) -> String {
    use windows_sys::Win32::Foundation::GetLastError;
    use windows_sys::Win32::System::Diagnostics::Debug::{FormatMessageW, FORMAT_MESSAGE_FROM_HMODULE, FORMAT_MESSAGE_FROM_SYSTEM, FORMAT_MESSAGE_IGNORE_INSERTS};
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    unsafe {
        let code = GetLastError();
        let module = GetModuleHandleW(wide("winhttp.dll").as_ptr());
        let mut buffer = [0u16; 512];
        let n = FormatMessageW(
            FORMAT_MESSAGE_FROM_HMODULE | FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS,
            module as *const _,
            code,
            0,
            buffer.as_mut_ptr(),
            buffer.len() as u32,
            std::ptr::null(),
        );
        let text = String::from_utf16_lossy(&buffer[..n as usize]).trim().to_string();
        if text.is_empty() {
            format!("{what} failed (error {code})")
        } else {
            format!("{what} failed: {text} (error {code})")
        }
    }
}

#[cfg(windows)]
fn send(r: &Value) -> Result<Value, String> {
    use std::ffi::c_void;
    use windows_sys::Win32::Networking::WinHttp::*;

    let text = |key: &str| r.get(key).and_then(Value::as_str).unwrap_or("").to_string();
    let method = { let m = text("method"); if m.is_empty() { "GET".to_string() } else { m.to_uppercase() } };
    let url = text("url");
    let timeout_ms = (r.get("timeoutSec").and_then(Value::as_f64).unwrap_or(60.0) * 1000.0).clamp(1000.0, 3_600_000.0) as i32;
    let proxy = text("proxy");
    let proxy_user = text("proxyUser");
    let proxy_password = text("proxyPassword");

    // Where to: scheme, host, port and the rest of the address, as WinHTTP reads them.
    let url_w = wide(&url);
    let mut parts = URL_COMPONENTS { dwStructSize: std::mem::size_of::<URL_COMPONENTS>() as u32, dwSchemeLength: u32::MAX, dwHostNameLength: u32::MAX, dwUrlPathLength: u32::MAX, dwExtraInfoLength: u32::MAX, ..Default::default() };
    if unsafe { WinHttpCrackUrl(url_w.as_ptr(), 0, 0, &mut parts) } == 0 {
        return Err(format!("'{url}' is not an address WinHTTP can read."));
    }
    let slice = |p: *mut u16, len: u32| -> String { if p.is_null() { String::new() } else { String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(p, len as usize) }) } };
    let host = slice(parts.lpszHostName, parts.dwHostNameLength);
    let path = format!("{}{}", slice(parts.lpszUrlPath, parts.dwUrlPathLength), slice(parts.lpszExtraInfo, parts.dwExtraInfoLength));
    let secure = parts.nScheme == WINHTTP_INTERNET_SCHEME_HTTPS;

    // Settings -> Network's proxy when one is set; otherwise Windows' own proxy settings (the automatic
    // access type, Windows 8.1 and later, then the older default).
    let agent = wide("Light Code");
    let session = if proxy.is_empty() {
        let s = unsafe { WinHttpOpen(agent.as_ptr(), WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, std::ptr::null(), std::ptr::null(), 0) };
        if s.is_null() { unsafe { WinHttpOpen(agent.as_ptr(), WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, std::ptr::null(), std::ptr::null(), 0) } } else { s }
    } else {
        let name = proxy.trim_end_matches('/').to_string();
        // "<-loopback>" removes WinHTTP's implicit bypass of loopback; nothing is bypassed but what NO_PROXY said,
        // and that was decided before the request got here.
        unsafe { WinHttpOpen(agent.as_ptr(), WINHTTP_ACCESS_TYPE_NAMED_PROXY, wide(&name).as_ptr(), wide("<-loopback>").as_ptr(), 0) }
    };
    if session.is_null() {
        return Err(last_error("Opening WinHTTP"));
    }
    let session = Handle(session);
    unsafe {
        WinHttpSetTimeouts(session.0, timeout_ms, timeout_ms, timeout_ms, timeout_ms);
        let protocols: u32 = WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2 | WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_3;
        if WinHttpSetOption(session.0, WINHTTP_OPTION_SECURE_PROTOCOLS, &protocols as *const u32 as *const c_void, 4) == 0 {
            // TLS 1.3 is unknown before Windows 11 / Server 2022; 1.2 alone then.
            let only12: u32 = WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2;
            WinHttpSetOption(session.0, WINHTTP_OPTION_SECURE_PROTOCOLS, &only12 as *const u32 as *const c_void, 4);
        }
    }
    let connection = unsafe { WinHttpConnect(session.0, wide(&host).as_ptr(), parts.nPort, 0) };
    if connection.is_null() {
        return Err(last_error(&format!("Connecting to {host}")));
    }
    let connection = Handle(connection);
    let request = unsafe {
        WinHttpOpenRequest(connection.0, wide(&method).as_ptr(), wide(&path).as_ptr(), std::ptr::null(), std::ptr::null(), std::ptr::null(), if secure { WINHTTP_FLAG_SECURE } else { 0 })
    };
    if request.is_null() {
        return Err(last_error("Opening the request"));
    }
    let request = Handle(request);
    unsafe {
        // The signed-in user's credentials may go to any server that asks, as .NET's UseDefaultCredentials did.
        let level: u32 = WINHTTP_AUTOLOGON_SECURITY_LEVEL_LOW;
        WinHttpSetOption(request.0, WINHTTP_OPTION_AUTOLOGON_POLICY, &level as *const u32 as *const c_void, 4);
    }

    // A client certificate, from a .pfx only (the request says so to the model before it gets here).
    let pfx = text("pfxFile");
    let _certificate = if pfx.is_empty() { None } else { Some(client_certificate(&pfx, &text("passphrase"), request.0)?) };

    let mut header_text = String::new();
    if let Some(Value::Object(headers)) = r.get("headers") {
        for (name, value) in headers {
            let value = match value {
                Value::String(s) => s.clone(),
                other => other.to_string(),
            };
            // A header name or value carrying a line break would add headers nobody approved.
            if name.contains(['\r', '\n', ':']) || value.contains(['\r', '\n']) {
                return Err(format!("The header '{name}' contains a line break or colon; it was not sent."));
            }
            header_text.push_str(&format!("{name}: {value}\r\n"));
        }
    }
    if !header_text.is_empty() {
        let w: Vec<u16> = header_text.encode_utf16().collect();
        if unsafe { WinHttpAddRequestHeaders(request.0, w.as_ptr(), w.len() as u32, WINHTTP_ADDREQ_FLAG_ADD | WINHTTP_ADDREQ_FLAG_REPLACE) } == 0 {
            return Err(last_error("Adding the headers"));
        }
    }
    let body: Vec<u8> = match r.get("body") {
        Some(Value::String(b)) => b.as_bytes().to_vec(),
        _ => Vec::new(),
    };

    let mut server_auth_tried = false;
    let mut proxy_auth_tried = false;
    let mut status: u32 = 0;
    for _ in 0..5 {
        let sent = unsafe {
            WinHttpSendRequest(request.0, std::ptr::null(), 0, if body.is_empty() { std::ptr::null() } else { body.as_ptr() as *const c_void }, body.len() as u32, body.len() as u32, 0)
        };
        if sent == 0 || unsafe { WinHttpReceiveResponse(request.0, std::ptr::null_mut()) } == 0 {
            return Err(last_error(&format!("Reaching {host}")));
        }
        let mut code: u32 = 0;
        let mut size = 4u32;
        unsafe {
            WinHttpQueryHeaders(request.0, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, std::ptr::null(), &mut code as *mut u32 as *mut c_void, &mut size, std::ptr::null_mut());
        }
        status = code;
        let (mut supported, mut first, mut target) = (0u32, 0u32, 0u32);
        if status == 401 && !server_auth_tried {
            server_auth_tried = true;
            if unsafe { WinHttpQueryAuthSchemes(request.0, &mut supported, &mut first, &mut target) } == 0 {
                break;
            }
            let scheme = if supported & WINHTTP_AUTH_SCHEME_NEGOTIATE != 0 { WINHTTP_AUTH_SCHEME_NEGOTIATE } else if supported & WINHTTP_AUTH_SCHEME_NTLM != 0 { WINHTTP_AUTH_SCHEME_NTLM } else { break };
            // No user name and password: the signed-in user's own credentials, through SSPI.
            unsafe { WinHttpSetCredentials(request.0, WINHTTP_AUTH_TARGET_SERVER, scheme, std::ptr::null(), std::ptr::null(), std::ptr::null_mut()) };
            continue;
        }
        if status == 407 && !proxy_auth_tried {
            proxy_auth_tried = true;
            if unsafe { WinHttpQueryAuthSchemes(request.0, &mut supported, &mut first, &mut target) } == 0 {
                break;
            }
            if proxy_user.is_empty() {
                let scheme = if supported & WINHTTP_AUTH_SCHEME_NEGOTIATE != 0 { WINHTTP_AUTH_SCHEME_NEGOTIATE } else if supported & WINHTTP_AUTH_SCHEME_NTLM != 0 { WINHTTP_AUTH_SCHEME_NTLM } else { break };
                unsafe { WinHttpSetCredentials(request.0, WINHTTP_AUTH_TARGET_PROXY, scheme, std::ptr::null(), std::ptr::null(), std::ptr::null_mut()) };
            } else {
                let scheme = [WINHTTP_AUTH_SCHEME_NEGOTIATE, WINHTTP_AUTH_SCHEME_NTLM, WINHTTP_AUTH_SCHEME_DIGEST, WINHTTP_AUTH_SCHEME_BASIC].into_iter().find(|s| supported & s != 0);
                let Some(scheme) = scheme else { break };
                let (user, password) = (wide(&proxy_user), wide(&proxy_password));
                unsafe { WinHttpSetCredentials(request.0, WINHTTP_AUTH_TARGET_PROXY, scheme, user.as_ptr(), password.as_ptr(), std::ptr::null_mut()) };
            }
            continue;
        }
        break;
    }

    // Headers, joined as .NET joined repeated ones.
    let mut headers = Map::new();
    unsafe {
        let mut size = 0u32;
        WinHttpQueryHeaders(request.0, WINHTTP_QUERY_RAW_HEADERS_CRLF, std::ptr::null(), std::ptr::null_mut(), &mut size, std::ptr::null_mut());
        if size > 0 {
            let mut buffer = vec![0u16; size as usize / 2 + 1];
            if WinHttpQueryHeaders(request.0, WINHTTP_QUERY_RAW_HEADERS_CRLF, std::ptr::null(), buffer.as_mut_ptr() as *mut c_void, &mut size, std::ptr::null_mut()) != 0 {
                let raw = String::from_utf16_lossy(&buffer[..size as usize / 2]);
                for line in raw.split("\r\n").skip(1) {
                    if let Some((name, value)) = line.split_once(':') {
                        let (name, value) = (name.trim().to_string(), value.trim().to_string());
                        let joined = match headers.get(&name).and_then(Value::as_str) {
                            Some(existing) => format!("{existing}, {value}"),
                            None => value,
                        };
                        headers.insert(name, json!(joined));
                    }
                }
            }
        }
    }
    let mut bytes = Vec::new();
    loop {
        let mut available = 0u32;
        if unsafe { WinHttpQueryDataAvailable(request.0, &mut available) } == 0 {
            return Err(last_error("Reading the answer"));
        }
        if available == 0 {
            break;
        }
        let mut chunk = vec![0u8; available as usize];
        let mut read = 0u32;
        if unsafe { WinHttpReadData(request.0, chunk.as_mut_ptr() as *mut c_void, available, &mut read) } == 0 {
            return Err(last_error("Reading the answer"));
        }
        if read == 0 {
            break;
        }
        bytes.extend_from_slice(&chunk[..read as usize]);
    }
    Ok(json!({ "status": status, "headers": headers, "body": base64(&bytes) }))
}

/// The first certificate with a private key from a .pfx, handed to WinHTTP for this request. The store is
/// kept open (and closed when the request is done) because the context points into it.
#[cfg(windows)]
struct Certificate {
    store: *mut std::ffi::c_void,
    context: *const windows_sys::Win32::Security::Cryptography::CERT_CONTEXT,
}
#[cfg(windows)]
impl Drop for Certificate {
    fn drop(&mut self) {
        use windows_sys::Win32::Security::Cryptography::{CertCloseStore, CertFreeCertificateContext};
        unsafe {
            if !self.context.is_null() {
                CertFreeCertificateContext(self.context);
            }
            if !self.store.is_null() {
                CertCloseStore(self.store, 0);
            }
        }
    }
}

#[cfg(windows)]
fn client_certificate(file: &str, passphrase: &str, request: *mut std::ffi::c_void) -> Result<Certificate, String> {
    use windows_sys::Win32::Networking::WinHttp::{WinHttpSetOption, WINHTTP_OPTION_CLIENT_CERT_CONTEXT};
    use windows_sys::Win32::Security::Cryptography::{CertDuplicateCertificateContext, CertEnumCertificatesInStore, PFXImportCertStore, CERT_CONTEXT, CRYPT_INTEGER_BLOB, CRYPT_USER_KEYSET};
    let bytes = std::fs::read(file).map_err(|e| format!("Could not read the certificate file '{file}': {e}"))?;
    let blob = CRYPT_INTEGER_BLOB { cbData: bytes.len() as u32, pbData: bytes.as_ptr() as *mut u8 };
    let store = unsafe { PFXImportCertStore(&blob, wide(passphrase).as_ptr(), CRYPT_USER_KEYSET) };
    if store.is_null() {
        return Err(format!("'{file}' could not be opened as a .pfx - check the passphrase."));
    }
    let first = unsafe { CertEnumCertificatesInStore(store, std::ptr::null()) };
    if first.is_null() {
        unsafe { windows_sys::Win32::Security::Cryptography::CertCloseStore(store, 0) };
        return Err(format!("'{file}' holds no certificate."));
    }
    let context = unsafe { CertDuplicateCertificateContext(first) };
    unsafe { windows_sys::Win32::Security::Cryptography::CertFreeCertificateContext(first) };
    let certificate = Certificate { store, context };
    if unsafe { WinHttpSetOption(request, WINHTTP_OPTION_CLIENT_CERT_CONTEXT, context as *const std::ffi::c_void, std::mem::size_of::<CERT_CONTEXT>() as u32) } == 0 {
        return Err(last_error("Presenting the client certificate"));
    }
    Ok(certificate)
}

#[cfg(test)]
mod tests {
    use super::base64;

    #[test]
    fn base64_matches_the_standard_alphabet() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(base64(&[0xff, 0xfe, 0x00]), "//4A");
    }
}
