//! Hort desktop app (ADR 0083): the bundled web app in its own window, `/api` passed on to the
//! user's Hort server, a global quick-find hotkey and a tray icon. No data of its own beyond a
//! cache – the server stays the only store. The same code is the iPhone app (ADR 0087), without
//! what only computers have: tray, hotkey and quick-find window, autostart and self-updates.

mod download;
#[cfg(desktop)]
mod loopback;
mod proxy;
mod shared;
mod store;
#[cfg(desktop)]
mod update;
#[cfg(mobile)]
#[path = "update_mobile.rs"]
mod update;

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::time::Duration;
use store::{normalize_server_url, Server, Store, DEFAULT_SHORTCUT};
#[cfg(desktop)]
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
#[cfg(desktop)]
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::webview::{DownloadEvent, NewWindowResponse};
use tauri::{AppHandle, Emitter, Manager, Runtime, State, Url, WebviewUrl, WebviewWindowBuilder};
#[cfg(desktop)]
use tauri::{WebviewWindow, WindowEvent};
#[cfg(desktop)]
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as _};
#[cfg(desktop)]
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_opener::OpenerExt;

const MAIN: &str = "main";
const QUICK: &str = "quick";
const SCHEME: &str = "hort";
#[cfg(desktop)]
const HIDDEN_ARG: &str = "--hidden";

/// Where the bundled web app lives (differs per platform, see Tauri's custom protocols).
fn app_origin() -> &'static str {
    if cfg!(windows) {
        "http://hort.localhost"
    } else {
        "hort://localhost"
    }
}

fn app_url(path: &str) -> Url {
    Url::parse(&format!("{}{path}", app_origin())).expect("app url")
}

fn is_app_url(url: &Url) -> bool {
    url.as_str().starts_with(&format!("{}/", app_origin())) || url.as_str() == app_origin()
}

struct Http(reqwest::Client);

#[cfg(desktop)]
#[derive(Default)]
struct Tray(std::sync::Mutex<Option<TrayIcon>>);

/// The tray texts last sent by the web app, to rebuild the menu when the servers change.
#[cfg(desktop)]
#[derive(Default)]
struct TrayLabels(std::sync::Mutex<Option<Labels>>);

// ---- windows ------------------------------------------------------------------------------

fn show_main<R: Runtime>(app: &AppHandle<R>) {
    #[cfg(desktop)]
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
    // A phone shows the app's only window anyway.
    #[cfg(mobile)]
    let _ = app;
}

#[cfg(desktop)]
fn toggle_quick<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window(QUICK) else {
        return;
    };
    if window.is_visible().unwrap_or(false) && window.is_focused().unwrap_or(false) {
        let _ = window.hide();
        return;
    }
    let _ = window.center();
    let _ = window.show();
    let _ = window.set_focus();
    let _ = window.emit("hort://quick-shown", ());
}

/// Links to other sites open in the default browser; the app window only shows Hort.
fn open_outside<R: Runtime>(app: &AppHandle<R>, url: &Url) {
    if matches!(url.scheme(), "http" | "https" | "mailto") {
        if let Err(error) = app.opener().open_url(url.as_str(), None::<&str>) {
            eprintln!("Could not open {url}: {error}");
        }
    }
}

fn build_window<'a, R: Runtime>(
    app: &'a AppHandle<R>,
    label: &str,
    path: &str,
) -> tauri::Result<WebviewWindowBuilder<'a, R, AppHandle<R>>> {
    let navigating = app.clone();
    let opening = app.clone();
    let downloading = app.clone();
    let builder = WebviewWindowBuilder::new(app, label, WebviewUrl::CustomProtocol(app_url(path)));
    // Development builds copy the page's console output to the terminal (`cargo run`).
    #[cfg(debug_assertions)]
    let builder = builder.initialization_script(DEBUG_CONSOLE);
    Ok(builder
        // HTML drag and drop (files onto the window, dnd-kit) instead of Tauri's own handler.
        .disable_drag_drop_handler()
        .on_navigation(move |url| {
            if is_app_url(url) || url.scheme() == "about" {
                return true;
            }
            open_outside(&navigating, url);
            false
        })
        .on_new_window(move |url, _features| {
            if is_app_url(&url) {
                if let Some(main) = opening.get_webview_window(MAIN) {
                    let _ = main.navigate(url);
                    show_main(&opening);
                }
            } else {
                open_outside(&opening, &url);
            }
            NewWindowResponse::Deny
        })
        .on_download(move |_webview, event| match event {
            DownloadEvent::Requested { url, destination } => {
                let name = destination
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .filter(|n| !n.is_empty())
                    .or_else(|| {
                        url.path_segments()
                            .and_then(|mut s| s.next_back().map(String::from))
                    })
                    .unwrap_or_else(|| "download".into());
                match downloading.path().download_dir() {
                    Ok(dir) => {
                        *destination = unique_path(&dir, &name);
                        true
                    }
                    Err(_) => false,
                }
            }
            DownloadEvent::Finished { success, .. } => {
                let _ = downloading.emit("hort://download-finished", success);
                true
            }
            _ => true,
        }))
}

fn unique_path(dir: &std::path::Path, name: &str) -> PathBuf {
    let candidate = dir.join(name);
    if !candidate.exists() {
        return candidate;
    }
    let (stem, ext) = match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => (stem.to_string(), format!(".{ext}")),
        _ => (name.to_string(), String::new()),
    };
    (1..)
        .map(|n| dir.join(format!("{stem} ({n}){ext}")))
        .find(|path| !path.exists())
        .expect("free file name")
}

#[cfg(desktop)]
fn create_windows<R: Runtime>(app: &AppHandle<R>, hidden: bool) -> tauri::Result<()> {
    let main = build_window(app, MAIN, "/")?
        .title("Hort")
        .inner_size(1280.0, 860.0)
        .min_inner_size(420.0, 480.0)
        .visible(!hidden)
        .build()?;
    // Closing the window keeps Hort in the tray (the hotkey still works); "Quit" ends it.
    let window = main.clone();
    main.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let _ = window.hide();
        }
    });

    let quick = build_window(app, QUICK, "/quick")?
        .title("Hort")
        .inner_size(680.0, 460.0)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .center()
        .build()?;
    let window: WebviewWindow<R> = quick.clone();
    quick.on_window_event(move |event| match event {
        WindowEvent::Focused(false) => {
            let _ = window.hide();
        }
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            let _ = window.hide();
        }
        _ => {}
    });
    Ok(())
}

#[cfg(mobile)]
fn create_windows<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    build_window(app, MAIN, "/")?.build()?;
    Ok(())
}

// ---- tray ---------------------------------------------------------------------------------

/// Menu texts come from the web app, which has the translations (packages/i18n).
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(mobile, allow(dead_code))]
struct Labels {
    open: String,
    quick_find: String,
    autostart: String,
    quit: String,
}

#[cfg(desktop)]
fn tray_menu<R: Runtime>(app: &AppHandle<R>, labels: &Labels) -> tauri::Result<Menu<R>> {
    let autostart = app.autolaunch().is_enabled().unwrap_or(false);
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, "open", &labels.open, true, None::<&str>)?,
            &MenuItem::with_id(app, "quick", &labels.quick_find, true, None::<&str>)?,
        ],
    )?;
    // With several servers (ADR 0092), one entry each; the active one is checked.
    let settings = app.state::<Store>().settings();
    if settings.servers.len() > 1 {
        menu.append(&PredefinedMenuItem::separator(app)?)?;
        for server in &settings.servers {
            let active = settings.active.as_deref() == Some(server.id.as_str());
            menu.append(&CheckMenuItem::with_id(
                app,
                format!("server:{}", server.id),
                &server.name,
                true,
                active,
                None::<&str>,
            )?)?;
        }
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&CheckMenuItem::with_id(
        app,
        "autostart",
        &labels.autostart,
        true,
        autostart,
        None::<&str>,
    )?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(
        app,
        "quit",
        &labels.quit,
        true,
        None::<&str>,
    )?)?;
    Ok(menu)
}

/// Rebuilds the tray menu after the servers changed (no-op before the web app sent texts).
fn refresh_tray(app: &AppHandle) {
    #[cfg(desktop)]
    {
        let labels = app
            .state::<TrayLabels>()
            .0
            .lock()
            .expect("labels lock")
            .clone();
        if let Some(labels) = labels {
            if let Err(error) = set_tray(app, &labels) {
                eprintln!("Could not update the tray menu: {error}");
            }
        }
    }
    #[cfg(mobile)]
    let _ = app;
}

#[cfg(desktop)]
fn set_tray(app: &AppHandle, labels: &Labels) -> tauri::Result<()> {
    let menu = tray_menu(app, labels)?;
    let state = app.state::<Tray>();
    let mut tray = state.0.lock().expect("tray lock");
    if let Some(existing) = tray.as_ref() {
        existing.set_menu(Some(menu))?;
        return Ok(());
    }
    let icon = app.default_window_icon().cloned().expect("app icon");
    let built = TrayIconBuilder::with_id("hort")
        .icon(icon)
        .tooltip("Hort")
        .menu(&menu)
        // macOS: the menu bar icon opens its menu; elsewhere a click opens the window.
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_main(app),
            "quick" => toggle_quick(app),
            "autostart" => {
                let launcher = app.autolaunch();
                let result = if launcher.is_enabled().unwrap_or(false) {
                    launcher.disable()
                } else {
                    launcher.enable()
                };
                if let Err(error) = result {
                    eprintln!("Could not change autostart: {error}");
                }
                let _ = app.emit("hort://autostart-changed", ());
            }
            "quit" => app.exit(0),
            id => {
                if let Some(server) = id.strip_prefix("server:") {
                    match app.state::<Store>().switch_server(server) {
                        Ok(true) => {
                            reload_windows(app);
                            refresh_tray(app);
                            show_main(app);
                        }
                        Ok(false) => show_main(app),
                        Err(error) => eprintln!("Could not switch the server: {error}"),
                    }
                }
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                if !cfg!(target_os = "macos") {
                    show_main(tray.app_handle());
                }
            }
        })
        .build(app)?;
    *tray = Some(built);
    Ok(())
}

// ---- commands -----------------------------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ServerInfo {
    id: String,
    url: String,
    name: String,
    active: bool,
    /// Changes made without a connection that wait for this server.
    pending: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopInfo {
    server_url: Option<String>,
    /// Every server the app knows (ADR 0092).
    servers: Vec<ServerInfo>,
    shortcut: String,
    default_shortcut: &'static str,
    autostart: bool,
    version: &'static str,
    /// The iPhone app: no hotkey, tray, autostart or self-updates (ADR 0087).
    mobile: bool,
    /// `None` until the user has answered whether the app may look for updates.
    update_check: Option<bool>,
}

#[cfg(desktop)]
fn autostart_enabled(app: &AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}
#[cfg(mobile)]
fn autostart_enabled(_app: &AppHandle) -> bool {
    false
}

#[tauri::command]
fn desktop_info(app: AppHandle, store: State<'_, Store>) -> DesktopInfo {
    let settings = store.settings();
    let servers = settings
        .servers
        .iter()
        .map(|server| ServerInfo {
            id: server.id.clone(),
            url: server.url.clone(),
            name: server.name.clone(),
            active: settings.active.as_deref() == Some(server.id.as_str()),
            pending: store.pending_changes(&server.id),
        })
        .collect();
    DesktopInfo {
        servers,
        shortcut: settings.shortcut().to_string(),
        server_url: settings.server_url.clone(),
        default_shortcut: DEFAULT_SHORTCUT,
        autostart: autostart_enabled(&app),
        version: env!("CARGO_PKG_VERSION"),
        mobile: cfg!(mobile),
        update_check: settings.update_check,
    }
}

/// Starts the app's pages afresh after a server switch: the main window at the start page (its
/// address may name things of the other server), the quick-find window where it was. Nothing
/// of the previous server stays in memory (queries, waiting changes).
fn reload_windows<R: Runtime>(app: &AppHandle<R>) {
    for (label, window) in app.webview_windows() {
        let script = if label == MAIN {
            "window.location.replace('/')"
        } else {
            "window.location.reload()"
        };
        if let Err(error) = window.eval(script) {
            eprintln!("Could not reload {label}: {error}");
        }
    }
}

/// Checks that a Hort server answers at the address; returns its origin.
async fn check_server(http: &Http, url: &str) -> Result<String, String> {
    let origin = normalize_server_url(url)?;
    let response = http
        .0
        .get(format!("{origin}/api/health"))
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .map_err(|_| "unreachable".to_string())?;
    let bytes = response
        .bytes()
        .await
        .map_err(|_| "unreachable".to_string())?;
    let body: serde_json::Value =
        serde_json::from_slice(&bytes).map_err(|_| "not_hort".to_string())?;
    if body.get("status").and_then(|s| s.as_str()) != Some("ok") {
        return Err("not_hort".into());
    }
    Ok(origin)
}

/// Adds a server (ADR 0092) after checking it, and switches to it. A known address keeps its
/// entry, session and cache.
#[tauri::command]
async fn add_server(
    app: AppHandle,
    url: String,
    name: Option<String>,
    store: State<'_, Store>,
    http: State<'_, Http>,
) -> Result<Server, String> {
    let origin = check_server(&http, &url).await?;
    let server = store.add_server(&origin, name.as_deref())?;
    if store.switch_server(&server.id)? {
        reload_windows(&app);
    }
    refresh_tray(&app);
    Ok(server)
}

/// The first server (setup page of older web builds): the same as adding one.
#[tauri::command]
async fn set_server(
    app: AppHandle,
    url: String,
    store: State<'_, Store>,
    http: State<'_, Http>,
) -> Result<String, String> {
    add_server(app, url, None, store, http)
        .await
        .map(|server| server.url)
}

/// Switches to another known server; the windows start afresh with its data.
#[tauri::command]
fn switch_server(app: AppHandle, store: State<'_, Store>, id: String) -> Result<bool, String> {
    let switched = store.switch_server(&id)?;
    if switched {
        reload_windows(&app);
        refresh_tray(&app);
    }
    Ok(switched)
}

#[tauri::command]
fn rename_server(
    app: AppHandle,
    store: State<'_, Store>,
    id: String,
    name: String,
) -> Result<Server, String> {
    let server = store.rename_server(&id, &name)?;
    refresh_tray(&app);
    Ok(server)
}

/// Forgets a server: signs out there if it answers, then removes its session and cache from
/// this device. Removing the active one switches to the next (or back to the setup page).
#[tauri::command]
async fn remove_server(
    app: AppHandle,
    store: State<'_, Store>,
    http: State<'_, Http>,
    id: String,
) -> Result<(), String> {
    let settings = store.settings();
    let server = settings
        .servers
        .iter()
        .find(|s| s.id == id)
        .cloned()
        .ok_or("unknown")?;
    if let Some(session) = store.session_of(&id) {
        // Best effort: an unreachable server simply keeps the session until it expires.
        let _ = http
            .0
            .post(format!("{}/api/auth/logout", server.url))
            .header("Cookie", format!("hort_session={session}"))
            .timeout(Duration::from_secs(5))
            .send()
            .await;
    }
    let was_active = settings.active.as_deref() == Some(id.as_str());
    store.remove_server(&id)?;
    if was_active {
        reload_windows(&app);
    }
    refresh_tray(&app);
    Ok(())
}

/// Changes the global hotkey; `None` restores the default. The old one stays on failure.
#[cfg(desktop)]
#[tauri::command]
fn set_shortcut(
    app: AppHandle,
    store: State<'_, Store>,
    shortcut: Option<String>,
) -> Result<String, String> {
    let next = shortcut.unwrap_or_else(|| DEFAULT_SHORTCUT.to_string());
    let parsed: Shortcut = next.parse().map_err(|_| "invalid".to_string())?;
    let previous = store.settings().shortcut().to_string();
    let shortcuts = app.global_shortcut();
    let _ = shortcuts.unregister_all();
    if shortcuts.register(parsed).is_err() {
        let _ = shortcuts.register(previous.as_str());
        return Err("taken".into());
    }
    let saved = (next != DEFAULT_SHORTCUT).then(|| next.clone());
    store.update_settings(|s| s.shortcut = saved)?;
    Ok(next)
}

#[cfg(mobile)]
#[tauri::command]
fn set_shortcut(shortcut: Option<String>) -> Result<String, String> {
    let _ = shortcut;
    Err("unsupported".into())
}

#[cfg(desktop)]
#[tauri::command]
fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let launcher = app.autolaunch();
    let result = if enabled {
        launcher.enable()
    } else {
        launcher.disable()
    };
    result.map_err(|e| e.to_string())?;
    Ok(launcher.is_enabled().unwrap_or(enabled))
}

#[cfg(mobile)]
#[tauri::command]
fn set_autostart(enabled: bool) -> Result<bool, String> {
    let _ = enabled;
    Err("unsupported".into())
}

#[tauri::command]
fn set_labels(app: AppHandle, labels: Labels) -> Result<(), String> {
    #[cfg(desktop)]
    {
        *app.state::<TrayLabels>().0.lock().expect("labels lock") = Some(labels.clone());
        set_tray(&app, &labels).map_err(|e| e.to_string())
    }
    #[cfg(mobile)]
    {
        let _ = (app, labels);
        Ok(())
    }
}

#[tauri::command]
fn hide_quick(app: AppHandle) {
    if let Some(window) = app.get_webview_window(QUICK) {
        let _ = window.hide();
    }
}

/// Shows a page of the app in the main window (from the quick-find window).
#[tauri::command]
fn show_in_main(app: AppHandle, path: String) -> Result<(), String> {
    if !path.starts_with('/') || path.starts_with("//") {
        return Err("invalid".into());
    }
    hide_quick(app.clone());
    if let Some(main) = app.get_webview_window(MAIN) {
        main.emit("hort://navigate", path)
            .map_err(|e| e.to_string())?;
    }
    show_main(&app);
    Ok(())
}

#[tauri::command]
fn open_external(app: AppHandle, url: String) -> Result<(), String> {
    let parsed = Url::parse(&url).map_err(|_| "invalid".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https" | "mailto") {
        return Err("invalid".into());
    }
    app.opener()
        .open_url(parsed.as_str(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[derive(Serialize)]
struct SignInCallback {
    code: String,
    state: String,
}

/// Opens the server's "connect the app" page in the browser and waits for its answer. The
/// code is exchanged for a session by the web app (`POST /api/auth/app-grants/exchange`).
#[tauri::command]
async fn browser_sign_in(
    app: AppHandle,
    store: State<'_, Store>,
    challenge: String,
    state: String,
    name: String,
    page: String,
) -> Result<SignInCallback, String> {
    let server = store.settings().server_url.ok_or("unconfigured")?;
    // iPhone (ADR 0087): the system sign-in window, which returns to hort-app://callback.
    #[cfg(mobile)]
    {
        let _ = (app, page);
        let mut url = Url::parse(&format!("{server}/connect-app")).map_err(|e| e.to_string())?;
        url.query_pairs_mut()
            .append_pair("callback", "hort-app")
            .append_pair("challenge", &challenge)
            .append_pair("state", &state)
            .append_pair("name", &name);
        let back = Url::parse(&shared::web_auth(url.as_str()).await?).map_err(|e| e.to_string())?;
        let value = |key: &str| {
            back.query_pairs()
                .find(|(k, _)| k == key)
                .map(|(_, v)| v.into_owned())
        };
        Ok(SignInCallback {
            code: value("code").ok_or("invalid")?,
            state: value("state").ok_or("invalid")?,
        })
    }
    #[cfg(desktop)]
    {
        let listener = loopback::bind().await?;
        let port = listener.local_addr().map_err(|e| e.to_string())?.port();
        let mut url = Url::parse(&format!("{server}/connect-app")).map_err(|e| e.to_string())?;
        url.query_pairs_mut()
            .append_pair("port", &port.to_string())
            .append_pair("challenge", &challenge)
            .append_pair("state", &state)
            .append_pair("name", &name);
        app.opener()
            .open_url(url.as_str(), None::<&str>)
            .map_err(|e| e.to_string())?;
        let callback = loopback::wait(listener, &page, Duration::from_secs(10 * 60)).await?;
        show_main(&app);
        Ok(SignInCallback {
            code: callback.code,
            state: callback.state,
        })
    }
}

/// Links the iPhone share extension kept while the server was out of reach (ADR 0087); the web
/// app sends them with its own queue.
#[tauri::command]
fn take_shared_links(store: State<'_, Store>) -> Vec<serde_json::Value> {
    store.take_share_queue()
}

#[tauri::command]
fn cache_get(store: State<'_, Store>, key: String) -> Result<Option<String>, String> {
    store.cache_get(&key)
}

#[tauri::command]
fn cache_set(store: State<'_, Store>, key: String, value: String) -> Result<(), String> {
    store.cache_set(&key, &value)
}

#[tauri::command]
fn cache_remove(store: State<'_, Store>, key: String) -> Result<(), String> {
    store.cache_remove(&key)
}

#[cfg(debug_assertions)]
const DEBUG_CONSOLE: &str = r#"
for (const level of ['log', 'info', 'warn', 'error']) {
  const original = console[level];
  console[level] = (...args) => {
    original(...args);
    const text = args.map((a) => (a instanceof Error ? a.stack || a.message : typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
    window.__TAURI_INTERNALS__?.invoke('debug_log', { level, text: location.pathname + ': ' + text }).catch(() => {});
  };
}
window.addEventListener('error', (e) => console.error('uncaught', e.message));
window.addEventListener('unhandledrejection', (e) => console.error('unhandled', String(e.reason)));
"#;

#[cfg(debug_assertions)]
#[tauri::command]
fn debug_log(level: String, text: String) {
    eprintln!("[console.{level}] {text}");
}

// ---- start --------------------------------------------------------------------------------

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let client = reqwest::Client::builder()
        .user_agent(proxy::user_agent())
        // The web app follows redirects itself (they stay inside the app, see proxy.rs).
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(300))
        .build()
        .expect("HTTP client");
    let protocol_client = client.clone();

    let builder = desktop_plugins(tauri::Builder::default())
        .plugin(tauri_plugin_opener::init())
        .manage(Http(client))
        .manage(proxy::Reachability::default())
        .manage(update::Pending::default())
        .register_asynchronous_uri_scheme_protocol(SCHEME, move |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            let client = protocol_client.clone();
            tauri::async_runtime::spawn(async move {
                responder.respond(proxy::handle(&app, &client, request).await);
            });
        })
        .setup(|app| {
            let handle = app.handle();
            let paths = handle.path();
            // iPhone: settings and session live where the share extension can read them.
            let own = paths.app_config_dir()?;
            let config_dir = match shared::app_group_dir() {
                Some(group) => {
                    Store::adopt(&own, &group);
                    group
                }
                None => own,
            };
            app.manage(Store::load(config_dir, paths.app_cache_dir()?));
            #[cfg(desktop)]
            {
                let shortcut = app.state::<Store>().settings().shortcut().to_string();
                if let Err(error) = handle.global_shortcut().register(shortcut.as_str()) {
                    eprintln!("Could not register the hotkey {shortcut}: {error}");
                }
                let hidden = std::env::args().any(|arg| arg == HIDDEN_ARG);
                create_windows(handle, hidden)?;
            }
            #[cfg(mobile)]
            create_windows(handle)?;
            update::start_background(handle.clone());
            Ok(())
        });
    let app = builder
        .invoke_handler(handlers())
        .build(tauri::generate_context!())
        .expect("error while building Hort");
    run_app(app);
}

/// What only computers have: one running copy, autostart, self-updates, the global hotkey and
/// the tray.
#[cfg(desktop)]
fn desktop_plugins(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main(app)
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![HIDDEN_ARG]),
        ))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        toggle_quick(app);
                    }
                })
                .build(),
        )
        .manage(Tray::default())
        .manage(TrayLabels::default())
}

#[cfg(mobile)]
fn desktop_plugins(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder
}

#[cfg(debug_assertions)]
fn handlers() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        debug_log,
        desktop_info,
        set_server,
        add_server,
        switch_server,
        rename_server,
        remove_server,
        set_shortcut,
        set_autostart,
        set_labels,
        hide_quick,
        show_in_main,
        open_external,
        browser_sign_in,
        take_shared_links,
        cache_get,
        cache_set,
        cache_remove,
        update::update_check,
        update::update_install,
        update::set_update_check,
        download::download_api,
        download::save_file,
        download::reveal_download,
    ]
}

#[cfg(not(debug_assertions))]
fn handlers() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        desktop_info,
        set_server,
        add_server,
        switch_server,
        rename_server,
        remove_server,
        set_shortcut,
        set_autostart,
        set_labels,
        hide_quick,
        show_in_main,
        open_external,
        browser_sign_in,
        take_shared_links,
        cache_get,
        cache_set,
        cache_remove,
        update::update_check,
        update::update_install,
        update::set_update_check,
        download::download_api,
        download::save_file,
        download::reveal_download,
    ]
}

fn run_app(app: tauri::App) {
    app.run(|app, event| {
        // macOS: clicking the Dock icon brings the window back.
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = event {
            show_main(app);
        }
        let _ = (app, event);
    });
}
