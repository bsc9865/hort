# 0101 – Bulk read state and placing in the cockpit

Status: accepted (2026-12-13)

## Context

Bulk actions (ADR 0027) covered tags, collections, catalog and trash. Marking a pile of articles
as read, or putting a handful of links into a cockpit group, still meant opening one bookmark at
a time. Rule runs (ADR 0045) already change read state and add cockpit links with undo, so the
audit snapshot can record both.

## Decision

- Two new bulk actions in `POST /bookmarks/bulk`:
  - `setReadState` (`unread` | `reading` | `read`): only bookmarks whose state differs count.
  - `addToGroup` (`groupId`): appends to the end of the group in the order of the request.
    Bookmarks already in the group, non-links (notes, files, images, PDFs: the cockpit opens web
    addresses, ADR 0060) and trashed ones are skipped. Catalog bookmarks become active, as when
    placing a single one.
- **Undo** reuses the existing snapshot fields: `readState`, and `addedDashboardItems` plus the
  previous `status` for the cockpit. The snapshot of `addToGroup` is completed after the insert,
  because the new item ids exist only then.
- The audit log's action check gains both names: migration 0039 rebuilds `audit_log` (it is not
  part of the change feed, so no triggers to recreate).
- The web app's bulk bar gets **Read state…** and **To cockpit…**; the latter reuses the
  "Add to cockpit" form, including creating a new group or tab.

## Consequences

- Clients that validate bulk actions against an older OpenAPI spec do not know the new types;
  existing types are unchanged, so this is a backwards-compatible addition.
- Bulk requests now process bookmarks in request order (relevant for cockpit and collection
  positions).
