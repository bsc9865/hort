# 0032 – Page archive

- Status: accepted
- Date: 2026-11-26

## Context

Phase 2 starts with the archive: a permanent copy of every saved page (single-file HTML, reader
view, screenshot, optional PDF), so dead links never lose content, and the basis for the reader
view and full-text search inside archived pages. Modern pages need a real browser to render.
New dependencies, a browser in the image and fetching arbitrary pages need care; defaults were
agreed with the maintainer.

## Decision

- **Engine**: headless Chromium driven by `playwright-core` (no bundled browser download). The
  Docker image installs Debian 13's `chromium-headless-shell` (security updates via the
  distribution, arm64 too, no desktop libraries); the base image moved from bookworm to trixie.
  `CHROMIUM_PATH` points elsewhere, `ARCHIVE=false` turns archiving off. Without a browser the
  feature reports itself unavailable and the rest of Hort works as before. Development and
  tests use Playwright's downloaded Chromium when present.
- **Capture** (`archive/capture.ts`): fresh browser context per page (no cookies, no logins,
  service workers blocked), `load` plus a short network-idle wait, one scroll pass for lazy
  images, first-screen JPEG screenshot (1280×800), optional A4 PDF. 60 s timeout.
- **Single-file HTML** with an own small inliner (`archive/inline.ts`) instead of SingleFile:
  scripts, frames, embeds, event handlers and `javascript:` URLs are removed in the page; then
  stylesheets become `<style>` and images, fonts and CSS backgrounds become data URIs from the
  responses the page loaded (no second fetch), up to 15 MB per snapshot. Complex sites lose
  some fidelity; SingleFile can replace the inliner later.
- **Reader view**: Mozilla Readability on a `linkedom` DOM; stored as a small HTML document with
  inlined images, plus plain text (for full-text search later). Pages without an article get
  none; their whole text is kept on the HTML snapshot.
- **SSRF**: Chromium sends every request – including localhost (`--proxy-bypass-list=<-loopback>`)
  – through a local forward proxy (`archive/proxy.ts`) that resolves the host itself and only
  connects to allowed addresses (same policy as `safeFetch`, `ALLOW_PRIVATE_NETWORKS` honoured),
  for the page, every redirect and every subresource. A page refused this way is recorded as
  `skipped` / `blocked`. Chromium runs with `--no-sandbox` (containers lack the user namespaces
  its sandbox needs); the container, the non-root user, the proxy and JavaScript-free stored
  copies are the isolation.
- **Viewing**: snapshots are served with `Content-Security-Policy: sandbox …; default-src 'none';
img-src data:; style-src 'unsafe-inline' data:; frame-ancestors 'self'` and shown in a
  sandboxed iframe – no script runs, the document has an opaque origin, nothing loads from
  other sites.
- **Opt-out**: `noarchive` (robots meta tag or `X-Robots-Tag`) is respected by default; users can
  turn that off and keep a "never archive these domains" list.
- **When**: new bookmarks are archived automatically (per-user setting, default on); existing
  ones and imports only via "Archive all bookmarks" (or `POST /api/archive/run`). Jobs run one
  at a time: the job worker gained a per-type `concurrency` limit, so archiving never takes
  every worker slot from metadata fetching. The browser starts on demand and quits after two
  idle minutes.
- **Storage**: tables `archives` (state per bookmark, own table so `bookmarks` is not rebuilt –
  that would drop the search triggers) and `snapshots` (latest file per kind); files in
  `DATA_DIR/archive`, named by SHA-256, shared between identical snapshots, unreferenced files
  removed by the hourly cleanup (after an hour, so running captures are safe). A screenshot
  becomes the preview image when a bookmark has none.
- **Export**: the JSON export lists snapshot metadata per bookmark (informational); the files are
  part of the data volume backup. A ZIP export of the archive can follow.

## Consequences

- The Docker image grows from about 430 MB to about 1.2 GB (Chromium ~570 MB). Users who do not
  want the archive can set `ARCHIVE=false` but still download the browser; a slim image variant
  is possible later.
- Archiving needs memory while it runs (a few hundred MB for Chromium).
- Only HTML pages are archived for now (`not_html` for PDFs and files).
