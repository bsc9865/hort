//! What the app keeps on disk: the server address, hotkey and update choice (settings.json), the session
//! (a file only the user can read) and the web app's query cache (ADR 0083).

use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const DEFAULT_SHORTCUT: &str = "CommandOrControl+Shift+Space";

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    /// Origin of the Hort server, e.g. `https://hort.example.org`.
    pub server_url: Option<String>,
    /// Global quick-find hotkey; `None` means the default.
    pub shortcut: Option<String>,
    /// Automatic update checks (ADR 0085); `None` until the user has been asked.
    #[serde(default)]
    pub update_check: Option<bool>,
}

impl Settings {
    pub fn shortcut(&self) -> &str {
        self.shortcut.as_deref().unwrap_or(DEFAULT_SHORTCUT)
    }
}

pub struct Store {
    config_dir: PathBuf,
    cache_dir: PathBuf,
    settings: Mutex<Settings>,
    session: Mutex<Option<String>>,
}

impl Store {
    pub fn load(config_dir: PathBuf, cache_dir: PathBuf) -> Self {
        let settings = fs::read(config_dir.join("settings.json"))
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        let session = fs::read_to_string(config_dir.join("session"))
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        Self {
            config_dir,
            cache_dir,
            settings: Mutex::new(settings),
            session: Mutex::new(session),
        }
    }

    pub fn settings(&self) -> Settings {
        self.settings.lock().expect("settings lock").clone()
    }

    pub fn update_settings(&self, change: impl FnOnce(&mut Settings)) -> Result<Settings, String> {
        let mut settings = self.settings.lock().expect("settings lock");
        change(&mut settings);
        let json = serde_json::to_vec_pretty(&*settings).map_err(|e| e.to_string())?;
        write_private(&self.config_dir.join("settings.json"), &json)?;
        Ok(settings.clone())
    }

    pub fn session(&self) -> Option<String> {
        self.session.lock().expect("session lock").clone()
    }

    pub fn set_session(&self, value: Option<String>) -> Result<(), String> {
        let mut session = self.session.lock().expect("session lock");
        if *session == value {
            return Ok(());
        }
        let path = self.config_dir.join("session");
        match &value {
            Some(token) => write_private(&path, token.as_bytes())?,
            None => match fs::remove_file(&path) {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => return Err(e.to_string()),
            },
        }
        *session = value;
        Ok(())
    }

    fn cache_path(&self, key: &str) -> Result<PathBuf, String> {
        let valid = !key.is_empty()
            && key.len() <= 64
            && key
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
        if !valid {
            return Err(format!("Invalid cache key {key:?}"));
        }
        Ok(self.cache_dir.join(format!("{key}.json")))
    }

    pub fn cache_get(&self, key: &str) -> Result<Option<String>, String> {
        match fs::read_to_string(self.cache_path(key)?) {
            Ok(value) => Ok(Some(value)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn cache_set(&self, key: &str, value: &str) -> Result<(), String> {
        write_private(&self.cache_path(key)?, value.as_bytes())
    }

    pub fn cache_remove(&self, key: &str) -> Result<(), String> {
        match fs::remove_file(self.cache_path(key)?) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }

    /// Drops everything cached for the previous account or server.
    pub fn clear_cache(&self) {
        if let Ok(entries) = fs::read_dir(&self.cache_dir) {
            for entry in entries.flatten() {
                if entry.path().extension().is_some_and(|ext| ext == "json") {
                    let _ = fs::remove_file(entry.path());
                }
            }
        }
    }
}

/// Writes atomically (temp file + rename), readable by the user only on Unix.
fn write_private(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or("No parent directory")?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("tmp");
    {
        let mut options = fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&tmp).map_err(|e| e.to_string())?;
        file.write_all(bytes).map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
    }
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

/// Accepts `hort.example.org`, `http://nas:3000/` etc. and returns the bare origin.
pub fn normalize_server_url(input: &str) -> Result<String, String> {
    let trimmed = input.trim();
    let with_scheme = if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };
    let url = reqwest::Url::parse(&with_scheme).map_err(|_| "invalid".to_string())?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err("invalid".into());
    }
    if url.host_str().is_none_or(str::is_empty) {
        return Err("invalid".into());
    }
    Ok(url.origin().ascii_serialization())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_store() -> (Store, PathBuf) {
        static NEXT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let n = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let dir =
            std::env::temp_dir().join(format!("hort-desktop-test-{}-{n}", std::process::id()));
        (Store::load(dir.join("config"), dir.join("cache")), dir)
    }

    #[test]
    fn normalizes_server_addresses() {
        assert_eq!(
            normalize_server_url("hort.example.org").unwrap(),
            "https://hort.example.org"
        );
        assert_eq!(
            normalize_server_url(" http://nas:3000/library ").unwrap(),
            "http://nas:3000"
        );
        assert_eq!(
            normalize_server_url("https://h.example:443/").unwrap(),
            "https://h.example"
        );
        assert!(normalize_server_url("ftp://nas").is_err());
        assert!(normalize_server_url("http://").is_err());
    }

    #[test]
    fn keeps_settings_and_session_across_loads() {
        let (store, dir) = temp_store();
        store
            .update_settings(|s| s.server_url = Some("https://h.example".into()))
            .unwrap();
        store.set_session(Some("secret".into())).unwrap();
        let again = Store::load(dir.join("config"), dir.join("cache"));
        assert_eq!(
            again.settings().server_url.as_deref(),
            Some("https://h.example")
        );
        assert_eq!(again.settings().shortcut(), DEFAULT_SHORTCUT);
        assert_eq!(again.session().as_deref(), Some("secret"));
        again.set_session(None).unwrap();
        assert_eq!(
            Store::load(dir.join("config"), dir.join("cache")).session(),
            None
        );
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn cache_keys_cannot_escape_the_directory() {
        let (store, dir) = temp_store();
        assert!(store.cache_set("../evil", "x").is_err());
        store.cache_set("query-cache", "{}").unwrap();
        assert_eq!(
            store.cache_get("query-cache").unwrap().as_deref(),
            Some("{}")
        );
        store.clear_cache();
        assert_eq!(store.cache_get("query-cache").unwrap(), None);
        let _ = fs::remove_dir_all(dir);
    }
}
