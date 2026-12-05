//! On phones the store updates the app (ADR 0087): the update commands exist so the web app
//! works unchanged, but never find anything.

use crate::store::Store;
use serde::Serialize;
use tauri::{AppHandle, State};

/// Same shape as on computers, so `run` manages it the same way.
#[derive(Default)]
pub struct Pending {
    _nothing: (),
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub current_version: String,
    pub notes: Option<String>,
}

#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    let _ = app;
    Ok(None)
}

#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), String> {
    let _ = app;
    Err("unsupported".into())
}

#[tauri::command]
pub fn set_update_check(store: State<'_, Store>, enabled: bool) -> Result<bool, String> {
    store.update_settings(|s| s.update_check = Some(enabled))?;
    Ok(enabled)
}

pub fn start_background(app: AppHandle) {
    let _ = app;
}
