# 0018 – Trash view, permanent delete and auto-empty

- Status: accepted
- Date: 2026-11-25

## Decision

- The trash is a library view (`GET /bookmarks?view=trash`, `/library?view=trash`); restore is
  the existing `PATCH status`. `DELETE /trash/{id}` and `DELETE /trash` delete for good; foreign
  keys cascade (tags, collections, cockpit placements) and FTS triggers clean the search index.
- Per-user settings API (`GET/PATCH /settings`, stored in `users.settings`) with
  `trashRetentionDays` (default 30, 0 = never). Unknown stored keys are kept.
- Expired trash is purged in the existing hourly cleanup (like expired sessions) – no extra job.
- Plain listings now return `total` (cheap count on the user/status index).

## Consequences

- Restoring from the trash view returns a bookmark to the library (`active`); the previous
  catalog status is only kept by the immediate undo after trashing.
- A JSON restore leaves account settings unchanged (ADR 0015); the export still contains them.
