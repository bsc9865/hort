# 0010 – Content-addressed asset store

- Status: accepted
- Date: 2026-11-25

## Context

The browser must never load third-party resources (privacy, strict CSP). Favicons and preview
images therefore have to be downloaded by the server, stored and served from Hort itself.
Many bookmarks share the same favicon.

## Decision

- Files are stored under `DATA_DIR/assets/<first two hex chars>/<sha256>`; the SHA-256 of the
  content is the asset id (table `assets`: id, MIME type, size). Identical files are stored
  once; writes are atomic (temp file + rename).
- The image type is **detected from the bytes** (PNG, JPEG, GIF, WebP, ICO, AVIF, SVG) – the
  remote `Content-Type` is never trusted; anything else is discarded.
- Served at `GET /api/assets/{id}` to signed-in users with `immutable` caching (the URL
  changes when the content changes), `nosniff` and – for SVG – a `sandbox` CSP so embedded
  scripts cannot run even when the file is opened directly.
- Bookmarks reference assets (`favicon`, `preview_image` → `assets.id`, `ON DELETE SET NULL`).

## Consequences

- Assets are part of the single data volume and its backup.
- Unreferenced assets (e.g. from previews that were never saved) accumulate; a periodic
  garbage collection job will remove them later.
- Images are stored as fetched (no resizing yet); a resize step can be added later without
  changing URLs semantics.
