# 0037 – Importers for other bookmark and read-later services

- Status: accepted
- Date: 2026-11-27

## Context

The roadmap asks for importers for Raindrop, Pocket, Pinboard, Instapaper, Linkwarden, Karakeep
and Omnivore. Several of them can export Netscape HTML (already supported, ADR 0012), but their
native exports carry more: read state, favorites, nested collections, highlights. Pocket and
Omnivore have shut down; their users hold ZIP archives.

## Decision

- **One upload, recognized by content** (`parseImportFile` in `@hort/importers`): ZIP by its
  signature, then Hort JSON, JSON by shape (Pinboard: array with `href`; Omnivore: array with
  `slug`/`savedAt`; Karakeep: `bookmarks`; Linkwarden: `collections`), CSV by its header line,
  the classic Pocket HTML by its "Unread"/"Read Archive" headings, otherwise Netscape HTML. File
  names are not trusted. The response names the `format`.
- **Every format maps to the existing `ParsedImport`**, extended by `readState` and `pinned`,
  so collections, tags, duplicates, dates and metadata jobs work exactly like the HTML import.
  Archived/read → `read`, Omnivore reading progress → `reading`, favorites/starred → pinned.
- **Lenient schemas**: unknown fields are ignored, missing ones are optional; a detected format
  with the wrong structure fails with `INVALID_IMPORT_FILE`.
- **Highlights become Markdown quotes in the note** (Raindrop, Omnivore). Hort's highlights
  (ADR 0035) are anchored in the archived text, which does not exist at import time; a later
  step could convert the quotes into highlights once the page is archived.
- **No new dependencies**: a small RFC 4180 CSV parser and a ZIP reader on `node:zlib`
  (stored/deflate, central directory, no encryption/ZIP64). Zip bombs are stopped by limits:
  20,000 entries, 200 MB declared total, and `maxOutputLength` per entry so data larger than
  declared fails.
- **Entries without an address** (Karakeep text notes, uploads) are skipped and counted:
  bookmarks need a URL today; notes as bookmarks are a later feature.

## Consequences

- Adding a format means one parser and one detection rule; the database side does not change.
- Formats are reconstructed from public documentation and real exports' shapes; fixtures in
  `packages/importers/src/formats.test.ts` pin the expected structure. Variants we have not
  seen fail with a clear error instead of importing garbage.
