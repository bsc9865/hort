# 0027 – Bulk actions and undo

- Status: accepted
- Date: 2026-11-26

## Context

The roadmap asks for bulk actions on many bookmarks (tags add/remove/replace, move, delete,
catalog) with undo backed by an `AuditLog` (CLAUDE.md data model). Single-bookmark actions
already undo client-side by sending the inverse request; that does not scale to hundreds of
bookmarks with different previous states.

## Decision

- **One endpoint**: `POST /api/bookmarks/bulk` with `{ ids, action }`, where `action` is a
  discriminated union: `addTags`, `removeTags`, `setTags`, `move` (exactly one collection, or
  none), `addToCollection`, `setStatus` (`active`/`catalog`, also restores from the trash),
  `trash`, `deleteForever` (trashed bookmarks only). At most 1000 ids; foreign and unknown ids
  are skipped silently (no existence leak); bookmarks the action would not change are not
  counted.
- **Snapshot undo**: in the same transaction the server stores, per affected bookmark, only the
  state the action changes (tag links with origin/confirmed, collection links with position, or
  status + `trashedAt`) in a new `audit_log` table. `POST /api/bookmarks/bulk/{id}/undo`
  restores that state once. Bookmarks, tags and collections deleted since are skipped; later
  edits to the same fields are overwritten (undo is meant right after the action, from the
  toast). Tags created by the action stay (empty tags are harmless and reused next time).
- **Retention**: entries are undoable and kept for 30 days (`UNDO_RETENTION_DAYS`), purged by the
  hourly cleanup. Deleting for good is not logged and needs a confirmation in the UI.
- **UI**: "Select" in every library listing (library, catalog, trash, collections, search)
  shows a checkbox per bookmark (Shift+click selects a range) and a sticky toolbar with the
  count, select all/none and the actions; tags and collection open a dialog. The result toast
  offers "Undo".

## Consequences

- The audit log is internal history, not user data: it is not part of the export.
- Adding an action type needs a migration (the `action` column has a CHECK constraint).
- Selection covers the loaded bookmarks; "select all matching a query" across pages can come
  later via a query-based variant of the endpoint.
