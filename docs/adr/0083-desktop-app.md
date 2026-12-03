# 0083 – Desktop app (Tauri)

- Status: accepted
- Date: 2026-12-02
- Supersedes the recommendation of [ADR 0076](0076-desktop-wrapper-assessment.md)

## Context

The maintainer wants native apps for Windows, macOS and Linux that work without a browser and
keep showing data when the server is out of reach, as step 1 of a later offline-first client
(step 2: writing offline with sync). ADR 0076 recommended Tauri; signing is postponed: the
first builds are unsigned (macOS ad hoc), which is acceptable for private and small-team use.

## Decision

**A Tauri v2 shell around the same web app** (`apps/desktop`), no second UI:

- **One origin for app and API.** The web build is bundled into the app and served from a
  custom protocol (`hort://localhost`, on Windows `http://hort.localhost`). The same protocol
  passes `/api/*` on to the configured server (reqwest in Rust). The web app keeps its relative
  URLs, `<img src="/api/assets/…">`, downloads, uploads and redirects – nothing in the web app
  needs to know about a server address. Mixed content (an `http://` server from a secure app
  page) and CORS do not arise.
- **Sessions, not tokens.** The app is a full client (settings, two-factor setup, admin), so
  it uses a normal session. Rust keeps the session cookie (file readable by the user only),
  adds it to proxied requests and updates it from `Set-Cookie` (sign-in, sign-out). The web
  view never sees it; the proxy drops `Origin`, `Referer`, `Sec-Fetch-*` and the web view's
  cookies, so the server's CSRF origin check passes for the app only (pages from other sites
  are never loaded in the app window: navigation to other origins opens the system browser).
  Server response headers pass through, so the sandbox CSP of archived pages still applies.
- **Sign-in through the browser** for single sign-on, passkeys and password managers
  (RFC 8252 loopback + PKCE): the app listens on `127.0.0.1:<random port>` and opens
  `/connect-app?port&challenge&state&name` in the system browser. The signed-in user confirms;
  `POST /auth/app-grants` (browser session only) returns
  `http://127.0.0.1:<port>/callback?code&state`; the app sends code and verifier to
  `POST /auth/app-grants/exchange`, which sets the session cookie like a sign-in. Codes live in
  memory for five minutes and are single use (like OIDC pending logins, ADR 0080). Password
  sign-in in the app window works unchanged through the proxy.
- **Read cache.** The TanStack Query cache is persisted to a file in the app's cache folder
  (`@tanstack/react-query-persist-client`, 30 days, cleared on server change and sign-out). When
  the server is unreachable the proxy answers `502` with `x-hort-desktop: offline`; the web app
  pauses queries (`onlineManager`) instead of failing, shows a notice, and Rust checks
  `/api/health` every 10 s and emits `hort://reachable` when it answers (timers in hidden web
  views are throttled, so the check is not done in the page). Mutations fail right away while
  offline; queued writes come with step 2.
- **Desktop features:** global hotkey (default `CommandOrControl+Shift+Space`, changeable,
  stored in `settings.json`) for a small always-on-top quick-find window (route `/quick`);
  tray/menu bar icon (menu texts come from the web app's i18n); closing the window keeps the
  app in the tray; single instance; optional autostart (hidden); downloads go to the
  Downloads folder.
- **Plugins:** `global-shortcut`, `single-instance`, `autostart`, `opener`. No HTTP plugin –
  the proxy does the networking. App commands are only reachable from the app's own windows.
- **Releases:** the release workflow builds a universal macOS `.dmg`, Windows `.msi` and NSIS
  `.exe`, Linux `.AppImage` and `.deb` (Ubuntu 22.04 for an older glibc) and attaches them to
  the GitHub release. CI runs `cargo fmt`, `clippy -D warnings`, `cargo test` and a Linux build.
  The version lives in `Cargo.toml` (kept in step by `scripts/version.mjs`).

## Consequences

- One UI for browser, PWA and desktop; desktop-specific code is small (`lib/desktop*.ts`, three
  routes, one settings section).
- Unsigned builds show warnings on first start; signing (Apple Developer ID, Windows code
  signing) and auto-update can be added later without changing the architecture. macOS
  signing and notarization: [ADR 0084](0084-macos-signing.md).
- Big responses are buffered by the protocol handler (no streaming); fine for exports and
  archive copies of normal size.
- Step 2 (offline writes and sync) adds a change feed on the server and an outbox in the web
  app; the desktop shell stays as it is.
