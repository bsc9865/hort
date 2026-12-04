//! Updates of the desktop app (ADR 0085): the release manifest `latest.json` on GitHub names
//! the newest version and its signed packages; the updater plugin checks the signature against
//! the public key in `tauri.conf.json` before it installs anything.
//!
//! Asking GitHub is a request to a third party, so nothing is checked until the user has
//! answered the question in the app (`Settings::update_check`), except when they press
//! "Check for updates" themselves.

use crate::store::Store;
use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, SystemTime};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

/// How often a running app looks for a new version.
const CHECK_EVERY: Duration = Duration::from_secs(24 * 60 * 60);
/// The first check waits a little, so starting the app stays quick.
const FIRST_CHECK_AFTER: Duration = Duration::from_secs(30);
/// How often the background task wakes up to see whether a check is due (a sleeping laptop
/// pauses timers, so it compares wall-clock times instead of sleeping for a whole day).
const WAKE_EVERY: Duration = Duration::from_secs(60 * 60);

/// The update found by the last check, kept until it is installed.
#[derive(Default)]
pub struct Pending {
    update: Mutex<Option<Update>>,
    last_check: Mutex<Option<SystemTime>>,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub current_version: String,
    pub notes: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    downloaded: u64,
    total: Option<u64>,
}

/// Whether the background task should ask for a new version now.
pub fn check_due(enabled: Option<bool>, last: Option<SystemTime>, now: SystemTime) -> bool {
    if enabled != Some(true) {
        return false;
    }
    match last {
        None => true,
        // A clock set back counts as due rather than never.
        Some(last) => now
            .duration_since(last)
            .map_or(true, |age| age >= CHECK_EVERY),
    }
}

async fn check(app: &AppHandle) -> Result<Option<UpdateInfo>, String> {
    let pending = app.state::<Pending>();
    *pending.last_check.lock().expect("update lock") = Some(SystemTime::now());
    let found = app
        .updater()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?;
    let info = found.as_ref().map(|update| UpdateInfo {
        version: update.version.clone(),
        current_version: update.current_version.clone(),
        notes: update.body.clone(),
    });
    *pending.update.lock().expect("update lock") = found;
    Ok(info)
}

/// Looks for a new version now (the user pressed the button, or the background task).
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    check(&app).await
}

/// Downloads and installs the update found by the last check, then restarts the app. On
/// Windows the installer takes over and ends the app itself.
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), String> {
    let update = app
        .state::<Pending>()
        .update
        .lock()
        .expect("update lock")
        .clone()
        .ok_or("no_update")?;
    let progress = app.clone();
    let mut downloaded: u64 = 0;
    update
        .download_and_install(
            move |chunk, total| {
                downloaded += chunk as u64;
                let _ = progress.emit("hort://update-progress", Progress { downloaded, total });
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    app.restart();
}

/// Turns the automatic check on or off (the answer to the question in the app).
#[tauri::command]
pub fn set_update_check(store: State<'_, Store>, enabled: bool) -> Result<bool, String> {
    store.update_settings(|s| s.update_check = Some(enabled))?;
    Ok(enabled)
}

/// Checks shortly after the start and then once a day while automatic checks are on, and
/// tells the web app (`hort://update-available`) when there is a new version.
pub fn start_background(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_CHECK_AFTER).await;
        loop {
            let enabled = app.state::<Store>().settings().update_check;
            let last = *app
                .state::<Pending>()
                .last_check
                .lock()
                .expect("update lock");
            if check_due(enabled, last, SystemTime::now()) {
                match check(&app).await {
                    Ok(Some(info)) => {
                        let _ = app.emit("hort://update-available", info);
                    }
                    Ok(None) => {}
                    Err(error) => eprintln!("Could not check for updates: {error}"),
                }
            }
            tokio::time::sleep(WAKE_EVERY).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_only_after_the_user_said_yes() {
        let now = SystemTime::now();
        assert!(!check_due(None, None, now));
        assert!(!check_due(Some(false), None, now));
        assert!(check_due(Some(true), None, now));
    }

    #[test]
    fn checks_once_a_day() {
        let now = SystemTime::now();
        let hour_ago = now - Duration::from_secs(60 * 60);
        let day_ago = now - CHECK_EVERY;
        assert!(!check_due(Some(true), Some(hour_ago), now));
        assert!(check_due(Some(true), Some(day_ago), now));
        // A clock set back must not stop the checks for good.
        assert!(check_due(Some(true), Some(now + CHECK_EVERY), now));
    }
}
