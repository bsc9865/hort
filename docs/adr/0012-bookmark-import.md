# 0012 – Importing Netscape bookmark files

- Status: accepted
- Date: 2026-11-25

## Context

Browsers and nearly all bookmark services (Bookmark Ninja, Pinboard, Raindrop, Linkwarden …)
export the Netscape bookmark HTML format. Bookmark Ninja's export, for example, maps its
dashboard exactly onto two folder levels (tab → group → link), carries comma-separated tags
(names may contain spaces) and stores notes in a non-standard `NOTES` attribute. The roadmap
budget is 10,000 bookmarks in under 30 s, with archiving/metadata afterwards.

## Decision

- **`packages/importers`** parses the file into a neutral structure (pure function, no
  database): folders, URL, title, `ADD_DATE` (s/ms/µs), `<DD>` description, `TAGS`, `NOTES`,
  embedded `ICON` (data URL ≤ 64 KB). Only http(s) URLs are imported; bookmarklets and other
  schemes are skipped and reported.
- **Folders become nested collections.** Existing collections with the same name under the
  same parent are reused, so re-importing does not duplicate the tree. This keeps the
  structure for a later conversion into cockpit tabs and groups.
- **Same URL several times in the file** (normalized comparison) → one bookmark in all those
  collections, tags merged, earliest date kept. URLs that are already saved are skipped by
  default (`skipDuplicates=false` imports them anyway).
- **Tags** are matched case-insensitively against existing ones.
- **One transaction** for the whole import (all or nothing), multi-row inserts in chunks.
  Bookmark ids are UUIDv7 generated from the original `ADD_DATE`, so the library stays
  chronological.
- **Job priority:** the `jobs` table got a `priority` column. Metadata jobs for imported
  bookmarks run at priority −10, so a bookmark saved interactively is processed first.
  Embedded favicons are stored directly; the job keeps them if the page has no icon.
- Upload limit 50 MB (`FILE_TOO_LARGE`, checked in the browser and by a body limit on the
  server); unreadable files return `INVALID_IMPORT_FILE`.

## Consequences

- 10,000 bookmarks import in about 0.5 s on a laptop (budget test in CI); a real
  Bookmark Ninja export with 670 entries in under 0.1 s.
- Until the collections UI exists, collection paths and tags are shown as chips in the list.
- Round-trip safety (export → import) will be tested once the export feature exists.
