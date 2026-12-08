//! What the app keeps on disk: the servers, hotkey and update choice (settings.json), the session
//! (a file only the user can read) and the web app's query cache (ADR 0083).
//!
//! Several servers (ADR 0092): each has its own folder for its session (`servers/<id>/session`
//! in the config folder) and its cache (`servers/<id>/` in the cache folder: query cache, waiting
//! changes, change feed cursor), so data of one never mixes with another. The active server's
//! address and session also sit at the top of the config folder, where the iPhone share
//! extension reads them.

use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const DEFAULT_SHORTCUT: &str = "CommandOrControl+Shift+Space";
/// Written by the iPhone share extension (`ShareExtension/ShareViewController.swift`).
const SHARE_QUEUE: &str = "share-queue.json";

/// A Hort server the app knows (ADR 0092).
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Server {
    pub id: String,
    /// Origin, e.g. `https://hort.example.org`.
    pub url: String,
    /// What the person calls it ("Work", "Home"); the host name by default.
    pub name: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    /// Origin of the active Hort server, e.g. `https://hort.example.org`.
    pub server_url: Option<String>,
    /// Every server the app knows; empty before the first one is set up.
    #[serde(default)]
    pub servers: Vec<Server>,
    /// Id of the active server.
    #[serde(default)]
    pub active: Option<String>,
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

    pub fn active_server(&self) -> Option<&Server> {
        let id = self.active.as_deref()?;
        self.servers.iter().find(|server| server.id == id)
    }
}

/// The host (and port) of an origin, as the default name of a server.
pub fn default_name(url: &str) -> String {
    reqwest::Url::parse(url)
        .ok()
        .and_then(|parsed| {
            let host = parsed.host_str()?.to_string();
            Some(match parsed.port() {
                Some(port) => format!("{host}:{port}"),
                None => host,
            })
        })
        .unwrap_or_else(|| url.to_string())
}

fn new_id() -> String {
    static NEXT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    let n = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    format!("s{nanos:x}{n:x}")
}

/// Ids become folder names: only what `new_id` produces is accepted.
fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 40 && id.chars().all(|c| c.is_ascii_alphanumeric())
}

pub struct Store {
    config_dir: PathBuf,
    cache_dir: PathBuf,
    settings: Mutex<Settings>,
    session: Mutex<Option<String>>,
}

impl Store {
    /// Moves settings and session from `old` (the app's own folder) to `new` (the folder shared
    /// with the share extension) once, so an installed app stays connected.
    pub fn adopt(old: &Path, new: &Path) {
        if new.join("settings.json").exists() {
            return;
        }
        let _ = fs::create_dir_all(new);
        for name in ["settings.json", "session"] {
            if let Ok(bytes) = fs::read(old.join(name)) {
                let _ = write_private(&new.join(name), &bytes);
                let _ = fs::remove_file(old.join(name));
            }
        }
    }

    pub fn load(config_dir: PathBuf, cache_dir: PathBuf) -> Self {
        let settings: Settings = fs::read(config_dir.join("settings.json"))
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        let session = read_session(&config_dir.join("session"));
        let store = Self {
            config_dir,
            cache_dir,
            settings: Mutex::new(settings),
            session: Mutex::new(session),
        };
        store.adopt_single_server();
        store
    }

    /// Before ADR 0092 there was one server and its cache at the top of the cache folder: it
    /// becomes the first entry, keeping its session and cache.
    fn adopt_single_server(&self) {
        let settings = self.settings();
        let Some(url) = settings.server_url.clone() else {
            return;
        };
        if !settings.servers.is_empty() {
            return;
        }
        let server = Server {
            id: new_id(),
            name: default_name(&url),
            url,
        };
        let target = self.cache_dir.join("servers").join(&server.id);
        if let Ok(entries) = fs::read_dir(&self.cache_dir) {
            let _ = fs::create_dir_all(&target);
            for entry in entries.flatten() {
                let path = entry.path();
                if path.extension().is_some_and(|ext| ext == "json") {
                    let _ = fs::rename(&path, target.join(entry.file_name()));
                }
            }
        }
        let id = server.id.clone();
        if let Err(error) = self.update_settings(|s| {
            s.servers.push(server);
            s.active = Some(id);
        }) {
            eprintln!("Could not adopt the server: {error}");
        }
    }

    fn server_config_dir(&self, id: &str) -> PathBuf {
        self.config_dir.join("servers").join(id)
    }

    fn server_cache_dir(&self, id: &str) -> PathBuf {
        self.cache_dir.join("servers").join(id)
    }

    /// Adds a server (an already known address keeps its entry) without switching to it.
    pub fn add_server(&self, url: &str, name: Option<&str>) -> Result<Server, String> {
        let name = name.map(str::trim).filter(|n| !n.is_empty());
        if let Some(known) = self.settings().servers.into_iter().find(|s| s.url == url) {
            return Ok(known);
        }
        let server = Server {
            id: new_id(),
            url: url.to_string(),
            name: name.map_or_else(|| default_name(url), str::to_string),
        };
        let added = server.clone();
        self.update_settings(|s| s.servers.push(added))?;
        Ok(server)
    }

    /// Makes `id` the active server: the current session goes to its server's folder, the
    /// chosen server's session comes back. `false` when it was active already.
    pub fn switch_server(&self, id: &str) -> Result<bool, String> {
        let settings = self.settings();
        let target = settings
            .servers
            .iter()
            .find(|s| s.id == id)
            .cloned()
            .ok_or("unknown")?;
        if settings.active.as_deref() == Some(id) {
            return Ok(false);
        }
        if let Some(previous) = settings.active.as_deref().filter(|p| valid_id(p)) {
            let file = self.server_config_dir(previous).join("session");
            match self.session() {
                Some(token) => write_private(&file, token.as_bytes())?,
                None => remove_if_present(&file)?,
            }
        }
        let file = self.server_config_dir(&target.id).join("session");
        let session = read_session(&file);
        remove_if_present(&file)?;
        self.set_session(session)?;
        self.update_settings(|s| {
            s.active = Some(target.id.clone());
            s.server_url = Some(target.url.clone());
        })?;
        Ok(true)
    }

    pub fn rename_server(&self, id: &str, name: &str) -> Result<Server, String> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 60 {
            return Err("invalid".into());
        }
        let mut renamed = None;
        self.update_settings(|s| {
            if let Some(server) = s.servers.iter_mut().find(|server| server.id == id) {
                server.name = name.to_string();
                renamed = Some(server.clone());
            }
        })?;
        renamed.ok_or_else(|| "unknown".into())
    }

    /// The session kept for a server (the active one's is at the top of the folder).
    pub fn session_of(&self, id: &str) -> Option<String> {
        if self.settings().active.as_deref() == Some(id) {
            return self.session();
        }
        if !valid_id(id) {
            return None;
        }
        read_session(&self.server_config_dir(id).join("session"))
    }

    /// Forgets a server with its session and cache. Removing the active one switches to the
    /// next; the last one leaves the app unconfigured. Returns the server active afterwards.
    pub fn remove_server(&self, id: &str) -> Result<Option<Server>, String> {
        let settings = self.settings();
        if !settings.servers.iter().any(|s| s.id == id) || !valid_id(id) {
            return Err("unknown".into());
        }
        if settings.active.as_deref() == Some(id) {
            match settings.servers.iter().find(|s| s.id != id) {
                Some(next) => {
                    self.switch_server(&next.id)?;
                }
                None => {
                    self.set_session(None)?;
                    self.update_settings(|s| {
                        s.active = None;
                        s.server_url = None;
                    })?;
                }
            }
        }
        let _ = fs::remove_dir_all(self.server_config_dir(id));
        let _ = fs::remove_dir_all(self.server_cache_dir(id));
        let after = self.update_settings(|s| s.servers.retain(|server| server.id != id))?;
        Ok(after.active_server().cloned())
    }

    /// Changes made without a connection that still wait for a server (the web app's queue).
    pub fn pending_changes(&self, id: &str) -> usize {
        if !valid_id(id) {
            return 0;
        }
        fs::read(self.server_cache_dir(id).join("outbox.json"))
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Vec<serde_json::Value>>(&bytes).ok())
            .map_or(0, |items| items.len())
    }

    /// Links saved by the iPhone share extension while the server was out of reach (ADR 0087),
    /// handed over once: the file is moved away before it is read, so a link the extension
    /// adds meanwhile lands in a new file.
    /// Links shared to another server (ADR 0092) stay in the queue until that one is active.
    pub fn take_share_queue(&self) -> Vec<serde_json::Value> {
        let file = self.config_dir.join(SHARE_QUEUE);
        let taken = self.config_dir.join(format!("{SHARE_QUEUE}.taken"));
        if fs::rename(&file, &taken).is_err() {
            return Vec::new();
        }
        let items = fs::read(&taken)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Vec<serde_json::Value>>(&bytes).ok())
            .unwrap_or_default();
        let _ = fs::remove_file(&taken);
        let active = self.settings().server_url;
        let (mine, others): (Vec<_>, Vec<_>) = items.into_iter().partition(|item| {
            item.get("server")
                .and_then(|s| s.as_str())
                .is_none_or(|server| Some(server.trim_end_matches('/')) == active.as_deref())
        });
        if !others.is_empty() {
            // The extension may have queued something meanwhile: keep both.
            let mut kept = fs::read(&file)
                .ok()
                .and_then(|bytes| serde_json::from_slice::<Vec<serde_json::Value>>(&bytes).ok())
                .unwrap_or_default();
            kept.extend(others);
            if let Ok(json) = serde_json::to_vec(&kept) {
                if let Err(error) = write_private(&file, &json) {
                    eprintln!("Could not keep shared links for other servers: {error}");
                }
            }
        }
        mine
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

    /// The active server's cache folder (the top folder while none is set up).
    fn active_cache_dir(&self) -> PathBuf {
        match self.settings().active {
            Some(id) if valid_id(&id) => self.server_cache_dir(&id),
            _ => self.cache_dir.clone(),
        }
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
        Ok(self.active_cache_dir().join(format!("{key}.json")))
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
}

fn read_session(path: &Path) -> Option<String> {
    fs::read_to_string(path)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn remove_if_present(path: &Path) -> Result<(), String> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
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
    fn hands_over_the_share_queue_once() {
        let (store, dir) = temp_store();
        assert!(store.take_share_queue().is_empty());
        fs::create_dir_all(dir.join("config")).unwrap();
        fs::write(
            dir.join("config").join(SHARE_QUEUE),
            r#"[{"key":"k","url":"https://example.org/"}]"#,
        )
        .unwrap();
        let items = store.take_share_queue();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0]["url"], "https://example.org/");
        assert!(store.take_share_queue().is_empty());
    }

    #[test]
    fn adopts_settings_into_the_shared_folder_once() {
        let (store, dir) = temp_store();
        store
            .update_settings(|s| s.server_url = Some("https://hort.example.org".into()))
            .unwrap();
        store.set_session(Some("token".into())).unwrap();
        let shared = dir.join("shared");
        Store::adopt(&dir.join("config"), &shared);
        let moved = Store::load(shared.clone(), dir.join("cache"));
        assert_eq!(
            moved.settings().server_url.as_deref(),
            Some("https://hort.example.org")
        );
        assert_eq!(moved.session().as_deref(), Some("token"));
        assert!(!dir.join("config").join("session").exists());
    }

    #[test]
    fn adopts_the_single_server_of_older_versions_with_session_and_cache() {
        let (_, dir) = temp_store();
        let config = dir.join("config");
        let cache = dir.join("cache");
        fs::create_dir_all(&config).unwrap();
        fs::create_dir_all(&cache).unwrap();
        fs::write(
            config.join("settings.json"),
            r#"{"serverUrl":"https://nas.example:3000"}"#,
        )
        .unwrap();
        fs::write(config.join("session"), "old-token").unwrap();
        fs::write(cache.join("outbox.json"), r#"[{"key":"a"},{"key":"b"}]"#).unwrap();

        let store = Store::load(config.clone(), cache.clone());
        let settings = store.settings();
        let server = settings.active_server().unwrap().clone();
        assert_eq!(server.url, "https://nas.example:3000");
        assert_eq!(server.name, "nas.example:3000");
        assert_eq!(store.session().as_deref(), Some("old-token"));
        assert_eq!(store.pending_changes(&server.id), 2);
        assert!(!cache.join("outbox.json").exists());
        // Loading again does not adopt twice.
        let again = Store::load(config, cache);
        assert_eq!(again.settings().servers.len(), 1);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn keeps_session_and_cache_per_server_when_switching() {
        let (store, dir) = temp_store();
        let work = store
            .add_server("https://work.example", Some("Work"))
            .unwrap();
        let home = store.add_server("https://home.example", None).unwrap();
        assert_eq!(home.name, "home.example");
        // The same address again keeps its entry.
        assert_eq!(
            store.add_server("https://work.example", None).unwrap().id,
            work.id
        );

        assert!(store.switch_server(&work.id).unwrap());
        assert!(!store.switch_server(&work.id).unwrap());
        store.set_session(Some("work-token".into())).unwrap();
        store.cache_set("outbox", r#"[{"key":"w"}]"#).unwrap();

        store.switch_server(&home.id).unwrap();
        assert_eq!(store.session(), None);
        assert_eq!(store.cache_get("outbox").unwrap(), None);
        assert_eq!(
            store.settings().server_url.as_deref(),
            Some("https://home.example")
        );
        store.set_session(Some("home-token".into())).unwrap();
        assert_eq!(store.pending_changes(&work.id), 1);
        assert_eq!(store.session_of(&work.id).as_deref(), Some("work-token"));

        store.switch_server(&work.id).unwrap();
        assert_eq!(store.session().as_deref(), Some("work-token"));
        assert!(store.cache_get("outbox").unwrap().is_some());
        let reloaded = Store::load(dir.join("config"), dir.join("cache"));
        assert_eq!(reloaded.session().as_deref(), Some("work-token"));
        assert_eq!(reloaded.session_of(&home.id).as_deref(), Some("home-token"));
        assert!(store.switch_server("nope").is_err());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn renames_and_removes_servers() {
        let (store, dir) = temp_store();
        let work = store.add_server("https://work.example", None).unwrap();
        let home = store.add_server("https://home.example", None).unwrap();
        store.switch_server(&work.id).unwrap();
        store.set_session(Some("work-token".into())).unwrap();
        store.cache_set("query-cache", "{}").unwrap();

        assert_eq!(
            store.rename_server(&work.id, " Firma ").unwrap().name,
            "Firma"
        );
        assert!(store.rename_server(&work.id, "  ").is_err());

        // Removing the active one switches to the next and forgets its data.
        let next = store.remove_server(&work.id).unwrap();
        assert_eq!(next.map(|s| s.id), Some(home.id.clone()));
        assert_eq!(store.session(), None);
        assert!(!dir.join("cache").join("servers").join(&work.id).exists());
        assert_eq!(store.settings().servers.len(), 1);

        // The last one leaves the app unconfigured.
        assert_eq!(store.remove_server(&home.id).unwrap(), None);
        assert_eq!(store.settings().server_url, None);
        assert!(store.remove_server(&home.id).is_err());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn hands_over_shared_links_only_to_their_server() {
        let (store, dir) = temp_store();
        let work = store.add_server("https://work.example", None).unwrap();
        store.switch_server(&work.id).unwrap();
        fs::write(
            dir.join("config").join(SHARE_QUEUE),
            r#"[{"key":"a","server":"https://work.example"},{"key":"b","server":"https://home.example"},{"key":"c"}]"#,
        )
        .unwrap();
        let keys: Vec<_> = store
            .take_share_queue()
            .iter()
            .map(|item| item["key"].as_str().unwrap().to_string())
            .collect();
        assert_eq!(keys, ["a", "c"]);
        let home = store.add_server("https://home.example", None).unwrap();
        store.switch_server(&home.id).unwrap();
        assert_eq!(store.take_share_queue()[0]["key"], "b");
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
        store.cache_remove("query-cache").unwrap();
        assert_eq!(store.cache_get("query-cache").unwrap(), None);
        let _ = fs::remove_dir_all(dir);
    }
}
