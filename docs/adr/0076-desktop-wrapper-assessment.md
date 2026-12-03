# 0076 – Assessment: desktop app wrapper with global hotkey

- Status: superseded by [ADR 0083](0083-desktop-app.md) (built with Tauri, unsigned at first)
- Date: 2026-11-29

## Context

Roadmap phase 4: a desktop app wrapper with a global hotkey. The browser extension already has
a quick-find window (Alt+Shift+F) and the address-bar keyword (ADR 0046), but these only work
while the browser is running and focused on a desktop where the browser owns the shortcut.

## Options

- **Electron**: ships its own Chromium (~100 MB per platform), well-known `globalShortcut` API.
- **Tauri**: uses the system web view, small downloads (~10 MB), Rust shell with a global
  shortcut plugin; needs Rust in the build and per-platform signing.
- **No wrapper**: the PWA installs as a desktop app (own window, dock icon) but cannot register
  system-wide shortcuts.

## Recommendation

When built: **Tauri**, as a thin shell around the same web app (no second UI):

- one window showing the server's `/` (the user enters the server address once),
- a global hotkey that opens a small always-on-top quick-find window (the web app's command
  palette, ADR 0026; it would need a small entry point that opens it directly) and hides it after opening a result,
- a tray icon; no data of its own – the server stays the only store.

Not now: unsigned desktop builds trigger warnings on macOS and Windows, and signing needs paid
developer accounts and a release pipeline for three platforms, while the extension's hotkey
covers most of the use. Revisit when someone can own the signed release pipeline.
