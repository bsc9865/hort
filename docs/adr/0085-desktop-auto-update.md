# 0085 – Updates of the desktop app

- Status: accepted
- Date: 2026-12-04
- Amends [ADR 0083](0083-desktop-app.md)

## Context

The desktop app (ADR 0083) is installed from the packages of a GitHub release. Without an update
mechanism every user has to notice new releases and reinstall by hand, and old versions stay in
use long after a fix. The app talks to GitHub for nothing else, and CLAUDE.md does not allow
requests to third parties from the client without an explicit setting.

## Decision

- **Tauri's updater plugin** (`tauri-plugin-updater`, used from Rust only; no JavaScript
  package). The app reads `latest.json` from
  `https://github.com/bsc9865/hort/releases/latest/download/latest.json`, which names the newest
  version and one signed package per platform: `Hort.app.tar.gz` (macOS, universal), the setup
  `.exe` and the `.msi` (Windows), the `.AppImage` and the `.deb` (Linux). The updater picks the
  package that matches how the app was installed. Pre-releases are not offered (`latest` skips
  them).
- **Own signature, separate from Apple's**: every update package is signed with a minisign key
  (`tauri signer generate`). The public key is in `tauri.conf.json`; the private key and its
  password are the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and
  `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. The app installs nothing whose signature does not match.
  `requireSignedVersion` is on: the signed comment carries the version, so a manifest cannot pass
  off an older (validly signed) package as a newer version. Losing the private key means
  installed apps can no longer be updated – it is kept in the maintainer's password manager too.
- **Asked first**: nothing is sent to GitHub until the user has answered a one-time question in
  the app ("Look for updates automatically?"). With yes, the app checks 30 seconds after the
  start and then once a day (it wakes up hourly and compares wall-clock time, because a sleeping
  computer pauses timers). The choice can be changed in **Settings → Desktop app**, which also
  has **Check for updates** – pressing it is an explicit request and works whatever the choice.
- **Installing needs a click**: a found update is offered in a banner and in the settings;
  **Update and restart** downloads it with a progress display, checks the signature, installs it
  and restarts the app. Windows runs the installer in passive mode (progress, no questions).
- **Release**: `desktop.yml` builds the update packages and signatures when the key secrets are
  set (without them it builds the installers only, with a warning). The release job writes
  `latest.json` with `scripts/updater-manifest.mjs` – the notes are the release's CHANGELOG
  section – and refuses to publish a release that would leave a platform without an update.
- The repository is public, so the app can download release files without signing in.

## Consequences

- One new Rust dependency (`tauri-plugin-updater`).
- Every release needs the updater key secrets; the first version that can update itself is the
  one after 1.1.0 (1.1.0 has no updater).
- A `.deb` installed system-wide is updated with `dpkg` through the system's password prompt.
- Updates of a fork need the fork's own key and endpoint in `tauri.conf.json`.
