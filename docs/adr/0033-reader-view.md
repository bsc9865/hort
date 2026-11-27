# 0033 – Reader view

- Status: accepted
- Date: 2026-11-27

## Context

The archive (ADR 0032) stores a reader version of each article. The roadmap asks for a reader
view with typography settings, progress and read state. Typography and scroll position need the
article in the app's own DOM; the archived page itself stays in its sandboxed frame.

## Decision

- **Rendering in the app DOM**: `GET /api/bookmarks/{id}/reader` returns the article HTML after an
  allowlist sanitizer on the server (`archive/sanitize.ts`, linkedom): text structure, tables,
  figures, links (http/https/mailto only, opened in a new tab with `noopener noreferrer
nofollow`) and images only as inlined `data:image/…` URIs. Scripts, styles, forms, frames,
  SVG, media, comments and every attribute outside the allowlist are removed; unknown wrapper
  elements keep their content. The web app's strict CSP (no inline scripts, no third-party
  requests) is the second line of defense.
- **Page**: `/read/$bookmarkId`, outside the app shell (distraction-free), with a thin progress
  bar, back, original, mark read/unread and a "Display" panel. The duplicated article heading
  that Readability often keeps is dropped; reading time assumes about 220 words per minute.
- **Typography** is stored per user in the server settings (`readerFont` serif/sans/mono,
  `readerFontSize` 14–28 px, `readerWidth` narrow/medium/wide, `readerTheme`
  auto/light/sepia/dark), so it follows the user across devices. `+`/`-` change the size. Own
  reader themes have their own color tokens with at least 4.5:1 contrast.
- **Progress**: new table `reading_progress` (own table, so `bookmarks` is not rebuilt) with the
  scroll position 0–1, saved every two seconds while it changes and when the page is hidden
  (`keepalive`), restored on the next visit, exposed as `readProgress` on bookmarks.
  `PUT /api/bookmarks/{id}/progress` turns an unread bookmark into `reading`.
- **Read state**: reaching the end (97 %) marks the bookmark as read once per visit (announced to
  screen readers); "Mark as unread" is not undone by it. The library shows "Read (40 %)" for
  bookmarks in progress.

## Consequences

- Only archived bookmarks with a recognizable article have a reader view; others link to the
  archive page.
- Highlights (next roadmap item) can build on the same sanitized DOM.
