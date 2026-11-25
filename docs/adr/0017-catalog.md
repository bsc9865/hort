# 0017 – Catalog: a status that hides cockpit placements

- Status: accepted
- Date: 2026-11-25

## Context

The catalog is a place for rarely used links: kept and searchable, but out of the cockpit and
the everyday library. The roadmap asks for one click to move a link in and out of the cockpit.
The domain model already has `bookmark.status = active | catalog | trashed`.

## Decision

- **Catalog is the existing status, nothing more.** Moving a bookmark to the catalog sets
  `status = 'catalog'`; its `dashboard_items` rows stay. The cockpit only shows `active`
  bookmarks (like trash, placements are hidden, not deleted), so "back to cockpit" restores the
  link at exactly its old position. No new tables, no migration.
- **Placing a catalog bookmark in a cockpit group activates it** – otherwise it would be invisible
  right after being added.
- **Bookmarks report `cockpitPlacements`** (tab and group, also while hidden), so the library can
  show where a link lives and offer "back to cockpit" vs. "add to cockpit…".
- **List filter `view=library|catalog`**: the library shows active bookmarks, the catalog is a
  separate view (`/library?view=catalog`). Search covers both (catalog hits carry a badge);
  `is:catalog` / `-is:catalog` filter.
- **UI**: "Move to catalog" in the group dialog (keyboard), a drop zone that appears while dragging
  a link (pointer/touch), per-entry actions in the library, undo toasts everywhere.
- **Export**: the HTML export with cockpit structure mirrors the visible cockpit and leaves catalog
  bookmarks out; JSON keeps everything, including hidden placements.

## Consequences

- A catalog bookmark that sits in several groups returns to all of them.
- Deleting a cockpit group still deletes its placements; the bookmark itself stays in the catalog.
- Moving a bookmark to the catalog via the API (`PATCH status`) has the same effect as in the UI.
