# 0070 – Two-way sync with browser bookmarks

- Status: accepted
- Date: 2026-11-29

## Context

Roadmap phase 3: two-way sync with native browser bookmarks (selected folders, via the
extension). Floccus (ADR 0069) covers whole-tree sync for those who use it; this is the built-in,
simpler variant.

## Decision

- **One folder ↔ one collection.** Turning the sync on (extension options) asks for the optional
  `bookmarks` permission, creates a folder "Hort: <collection>" under "Other bookmarks" and syncs.
  The background worker repeats it every 15 minutes (`alarms`, no permission warning) and ten
  seconds after changes in the browser's bookmarks; its own changes do not trigger new rounds.
- **Deciding by "known" addresses:** the addresses on both sides after the last sync are kept
  (extension storage). An address missing on one side is a deletion if it was known, else new on
  the other side. Comparison by normalized URL.
- **Deletions are mild in Hort's direction:** a bookmark deleted in the browser only leaves the
  collection – it stays in the library (the plan first said "deletions only after asking"; this
  needs no question and loses nothing). A bookmark that left the collection in Hort is removed
  from the browser folder.
- New browser bookmarks whose address is already saved elsewhere in Hort join the collection
  instead of being saved twice.
- Not synced: sub-folders, titles after the first copy, notes/files.

## Consequences

- `planSync` is pure and unit-tested; `runSync` runs it against the Hort client and the browser
  API (both replaceable in tests).
