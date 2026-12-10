//! `fire-fs vault`: Fire Code's saved credentials, read for Light Code (the VS Code extension, a plain Node host,
//! the JetBrains plugin) when Fire Code is installed for this Windows user.
//!
//! Asked for: "enhance light code so it can read fire code saved credentials if needed". The vault key is
//! protected with DPAPI (`vault.rs`), which Node cannot reach without a native module; this helper already ships
//! with both products, so it opens the vault here and hands back **only** the values asked for, and only values of
//! saved credentials (`credential:<id>#<field>`) - never the key, never another codebase's settings. It never
//! creates a key or writes anything: a vault that does not exist is an answer, not something to make.
//!
//! Same user, same machine: DPAPI refuses anybody else, as it does for Fire Code itself (§3: no protection from
//! another process running as the same user is claimed).
//!
//! Request: `{ "op": "vault", "folder": "<Fire Code's data folder>", "keys": ["credential:abc#password", ...] }`.
//! Answer:  `{ "ok": true, "values": { "credential:abc#password": "..." } }` - a key with no value is left out.

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::path::PathBuf;

pub fn run(request: &Value) -> Result<Value, String> {
    let folder = request.get("folder").and_then(Value::as_str).ok_or("vault: \"folder\" (Fire Code's data folder) is required.")?;
    let keys: Vec<String> = request
        .get("keys")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(|k| k.as_str().map(str::to_string)).collect())
        .unwrap_or_default();
    if keys.is_empty() {
        return Err("vault: \"keys\" must name at least one saved credential.".into());
    }
    if let Some(bad) = keys.iter().find(|k| !is_credential_key(k)) {
        return Err(format!("vault: only saved credentials can be read (credential:<id>#<field>), not \"{bad}\"."));
    }
    let root = PathBuf::from(folder);
    let key_file = root.join("vault.key");
    let sealed = std::fs::read(&key_file).map_err(|_| format!("Fire Code has no credential vault in {folder}."))?;
    let plain = dpapi_unprotect(&sealed).ok_or_else(|| {
        format!("{} could not be opened - it belongs to another Windows user or machine.", key_file.display())
    })?;
    let key = <[u8; 32]>::try_from(plain.as_slice()).map_err(|_| format!("{} is damaged.", key_file.display()))?;
    let secrets = open_secrets(&root.join("secrets.json"), &key)?;
    let mut values = Map::new();
    for k in keys {
        if let Some(v) = secrets.get(&k) {
            values.insert(k, json!(v));
        }
    }
    Ok(json!({ "ok": true, "values": values }))
}

/// `credential:<id>#<field>`, with an id and a field of plain characters.
fn is_credential_key(key: &str) -> bool {
    let Some(rest) = key.strip_prefix("credential:") else { return false };
    let Some((id, field)) = rest.split_once('#') else { return false };
    let plain = |s: &str| !s.is_empty() && s.len() <= 200 && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    plain(id) && plain(field)
}

fn open_secrets(file: &PathBuf, key: &[u8; 32]) -> Result<BTreeMap<String, String>, String> {
    let text = match std::fs::read_to_string(file) {
        Ok(t) => t,
        Err(_) => return Ok(BTreeMap::new()),
    };
    let envelope: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|_| format!("{} is damaged.", file.display()))?;
    let field = |name: &str| envelope.get(name).and_then(Value::as_str).and_then(base64_decode);
    let (Some(iv), Some(mut data), Some(tag)) = (field("iv"), field("data"), field("tag")) else {
        return Err(format!("{} is not a sealed vault.", file.display()));
    };
    if iv.len() != 12 {
        return Err("The vault is damaged (iv length).".into());
    }
    data.extend(tag);
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
    let plain = cipher
        .decrypt(Nonce::from_slice(&iv), data.as_slice())
        .map_err(|_| "Fire Code's vault could not be opened with this machine's key.".to_string())?;
    serde_json::from_slice(&plain).map_err(|_| "Fire Code's vault contents are damaged.".to_string())
}

fn base64_decode(text: &str) -> Option<Vec<u8>> {
    let value = |c: u8| -> Option<u32> {
        Some(match c {
            b'A'..=b'Z' => (c - b'A') as u32,
            b'a'..=b'z' => (c - b'a') as u32 + 26,
            b'0'..=b'9' => (c - b'0') as u32 + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            _ => return None,
        })
    };
    let bytes: Vec<u8> = text.bytes().filter(|b| !b.is_ascii_whitespace() && *b != b'=').collect();
    let mut out = Vec::with_capacity(bytes.len() * 3 / 4);
    for chunk in bytes.chunks(4) {
        let mut n = 0u32;
        for (i, b) in chunk.iter().enumerate() {
            n |= value(*b)? << (18 - 6 * i as u32);
        }
        out.push((n >> 16) as u8);
        if chunk.len() > 2 {
            out.push((n >> 8) as u8);
        }
        if chunk.len() > 3 {
            out.push(n as u8);
        }
    }
    Some(out)
}

#[cfg(windows)]
fn dpapi_unprotect(data: &[u8]) -> Option<Vec<u8>> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB};
    let input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
    let mut output = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
    let ok = unsafe {
        CryptUnprotectData(&input, std::ptr::null_mut(), std::ptr::null(), std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut output)
    };
    if ok == 0 || output.pbData.is_null() {
        return None;
    }
    let bytes = unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
    unsafe {
        LocalFree(output.pbData as _);
    }
    Some(bytes)
}

#[cfg(not(windows))]
fn dpapi_unprotect(_data: &[u8]) -> Option<Vec<u8>> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_saved_credential_keys_are_readable() {
        assert!(is_credential_key("credential:ab12-x#password"));
        assert!(!is_credential_key("profile:gateway:apiKey"));
        assert!(!is_credential_key("credential:ab#"));
        assert!(!is_credential_key("credential:a b#password"));
        let refused = run(&json!({ "folder": "x", "keys": ["profile:gateway:apiKey"] })).unwrap_err();
        assert!(refused.contains("only saved credentials"));
    }

    #[test]
    fn decodes_what_the_vault_writes() {
        assert_eq!(base64_decode("aGVsbG8=").unwrap(), b"hello");
        assert_eq!(base64_decode("aGk").unwrap(), b"hi");
    }

    #[cfg(windows)]
    #[test]
    fn reads_a_value_from_a_vault_sealed_as_fire_code_seals_it() {
        use aes_gcm::aead::{AeadCore, OsRng};
        use windows_sys::Win32::Foundation::LocalFree;
        use windows_sys::Win32::Security::Cryptography::{CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB};
        let dir = std::env::temp_dir().join(format!("fire-vault-read-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let key: [u8; 32] = Aes256Gcm::generate_key(&mut OsRng).into();
        let input = CRYPT_INTEGER_BLOB { cbData: 32, pbData: key.as_ptr() as *mut u8 };
        let mut output = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
        let ok = unsafe { CryptProtectData(&input, std::ptr::null(), std::ptr::null(), std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut output) };
        assert!(ok != 0);
        let sealed = unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
        unsafe { LocalFree(output.pbData as _) };
        std::fs::write(dir.join("vault.key"), sealed).unwrap();
        let map = json!({ "credential:abc#password": "s3cret", "profile:gw:apiKey": "other" });
        let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
        let mut data = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&key)).encrypt(&nonce, map.to_string().as_bytes()).unwrap();
        let tag = data.split_off(data.len() - 16);
        let enc = |b: &[u8]| -> String {
            const A: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
            let mut s = String::new();
            for c in b.chunks(3) {
                let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
                for i in 0..4 {
                    s.push(if i <= c.len() { A[(n >> (18 - 6 * i)) as usize & 63] as char } else { '=' });
                }
            }
            s
        };
        let envelope = json!({ "sunVault": 1, "iv": enc(&nonce), "tag": enc(&tag), "data": enc(&data) });
        std::fs::write(dir.join("secrets.json"), envelope.to_string()).unwrap();
        let answer = run(&json!({ "folder": dir.to_string_lossy(), "keys": ["credential:abc#password", "credential:none#password"] })).unwrap();
        assert_eq!(answer["values"], json!({ "credential:abc#password": "s3cret" }));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
