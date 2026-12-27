//! Downloads for the web app. WebKit (the Mac and iPhone web view) hands a download to its
//! network process, which does not know the app's `hort://` protocol, so `<a download>` on
//! `/api/…` silently failed there. The web app asks the app instead: it fetches the file with
//! its own session and writes it to the Downloads folder, on every computer alike.

use crate::proxy;
use crate::store::Store;
use crate::Http;
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::http::header;
use tauri::{AppHandle, Manager, Runtime, State};
use tauri_plugin_opener::OpenerExt;
use tokio::io::AsyncWriteExt;

/// Large backups over a slow line take a while; the client's usual limit is five minutes.
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(4 * 60 * 60);

/// What came of a download. `path` is set when the file was saved; otherwise `status` says
/// what the server answered.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    status: u16,
    path: Option<String>,
    name: Option<String>,
    /// The server's own `x-hort-*` headers (the e-book reports its article count there).
    headers: HashMap<String, String>,
}

fn downloads_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    app.path()
        .download_dir()
        .map_err(|_| "unsupported".to_string())
}

/// Saves `GET path` (an `/api/…` address) in the Downloads folder.
#[tauri::command]
pub async fn download_api(
    app: AppHandle,
    http: State<'_, Http>,
    store: State<'_, Store>,
    path: String,
) -> Result<Saved, String> {
    if !(path.starts_with("/api/") && !path.contains("..")) {
        return Err("invalid".into());
    }
    let Some(server) = store.settings().server_url else {
        return Err("unconfigured".into());
    };
    let mut request = http
        .0
        .get(format!("{server}{path}"))
        .timeout(DOWNLOAD_TIMEOUT)
        .header(header::USER_AGENT, proxy::user_agent());
    if let Some(session) = store.session() {
        request = request.header(header::COOKIE, proxy::session_cookie(&session));
    }
    let mut response = request.send().await.map_err(|_| "offline".to_string())?;
    for value in response.headers().get_all(header::SET_COOKIE) {
        if let Some(update) = value.to_str().ok().and_then(proxy::session_update) {
            if let Err(error) = store.set_session(update) {
                eprintln!("Could not store the session: {error}");
            }
        }
    }
    let status = response.status().as_u16();
    let headers = response
        .headers()
        .iter()
        .filter(|(name, _)| name.as_str().starts_with("x-hort-"))
        .filter_map(|(name, value)| Some((name.to_string(), value.to_str().ok()?.to_string())))
        .collect();
    if !response.status().is_success() {
        return Ok(Saved {
            status,
            path: None,
            name: None,
            headers,
        });
    }
    let name = response
        .headers()
        .get(header::CONTENT_DISPOSITION)
        .and_then(|value| value.to_str().ok())
        .and_then(disposition_name)
        .or_else(|| path.split('?').next()?.rsplit('/').next().map(String::from))
        .map(|name| safe_name(&name))
        .unwrap_or_else(|| "download".into());
    let target = crate::unique_path(&downloads_dir(&app)?, &name);
    let mut file = tokio::fs::File::create(&target)
        .await
        .map_err(|e| e.to_string())?;
    let written: Result<(), String> = async {
        while let Some(chunk) = response.chunk().await.map_err(|_| "offline".to_string())? {
            file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        }
        file.flush().await.map_err(|e| e.to_string())
    }
    .await;
    if let Err(error) = written {
        drop(file);
        let _ = tokio::fs::remove_file(&target).await;
        return Err(error);
    }
    Ok(saved(status, &target, headers))
}

/// Saves bytes the page made itself (recovery codes, for instance) in the Downloads folder.
/// The body is the file; the `x-file-name` header its percent-encoded name.
#[tauri::command]
pub fn save_file(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<Saved, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("invalid".into());
    };
    let name = request
        .headers()
        .get("x-file-name")
        .and_then(|value| value.to_str().ok())
        .map(|value| safe_name(&percent_decode(value)))
        .unwrap_or_else(|| "download".into());
    let target = crate::unique_path(&downloads_dir(&app)?, &name);
    std::fs::write(&target, bytes).map_err(|e| e.to_string())?;
    Ok(saved(200, &target, HashMap::new()))
}

/// Shows a saved download in the Finder (Explorer, file manager).
#[tauri::command]
pub fn reveal_download(app: AppHandle, path: String) -> Result<(), String> {
    let dir = downloads_dir(&app)?
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let file = Path::new(&path).canonicalize().map_err(|e| e.to_string())?;
    if !file.starts_with(&dir) {
        return Err("invalid".into());
    }
    app.opener()
        .reveal_item_in_dir(file)
        .map_err(|e| e.to_string())
}

fn saved(status: u16, target: &Path, headers: HashMap<String, String>) -> Saved {
    Saved {
        status,
        path: Some(target.display().to_string()),
        name: target
            .file_name()
            .map(|name| name.to_string_lossy().into_owned()),
        headers,
    }
}

/// The file name of a `Content-Disposition` header; `filename*` (RFC 6266) wins.
fn disposition_name(value: &str) -> Option<String> {
    let mut plain = None;
    for part in value.split(';').map(str::trim) {
        let Some((key, raw)) = part.split_once('=') else {
            continue;
        };
        match key.trim().to_ascii_lowercase().as_str() {
            "filename*" => {
                let (charset, rest) = raw.split_once('\'')?;
                let encoded = rest.split_once('\'').map_or(rest, |(_, encoded)| encoded);
                if charset.eq_ignore_ascii_case("utf-8") {
                    return Some(percent_decode(encoded));
                }
            }
            "filename" => plain = Some(raw.trim().trim_matches('"').to_string()),
            _ => {}
        }
    }
    plain
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = |b: u8| (b as char).to_digit(16);
            if let (Some(high), Some(low)) = (hex(bytes[i + 1]), hex(bytes[i + 2])) {
                out.push((high * 16 + low) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// A name that stays inside the Downloads folder and is valid on every system.
fn safe_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    let cleaned = cleaned.trim().trim_start_matches('.').trim();
    if cleaned.is_empty() {
        "download".into()
    } else {
        cleaned.chars().take(200).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_file_name_of_a_download() {
        assert_eq!(
            disposition_name(r#"attachment; filename="hort-export-2026-12-27.json""#),
            Some("hort-export-2026-12-27.json".into())
        );
        assert_eq!(
            disposition_name(
                r#"attachment; filename="Gr_n.pdf"; filename*=UTF-8''Gr%C3%BCn%20Tee.pdf"#
            ),
            Some("Grün Tee.pdf".into())
        );
        assert_eq!(disposition_name("inline"), None);
    }

    #[test]
    fn keeps_names_inside_the_downloads_folder() {
        assert_eq!(safe_name("../../etc/passwd"), "_.._etc_passwd");
        assert_eq!(safe_name(".hidden"), "hidden");
        assert_eq!(safe_name("a:b?.txt"), "a_b_.txt");
        assert_eq!(safe_name("  "), "download");
    }

    #[test]
    fn decodes_percent_escapes() {
        assert_eq!(percent_decode("hort%20codes.txt"), "hort codes.txt");
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(percent_decode("%zz"), "%zz");
    }
}
