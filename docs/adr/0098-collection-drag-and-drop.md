# 0098 – Moving collections by drag and drop

Status: accepted (2026-12-10)

## Context

Collections could only be moved through **Edit collection → parent** (always to the end of the
new level) or sorted by name. Reordering a tree – especially after an import – needs direct
manipulation, as in every file manager.

## Decision

- **API:** `PUT /api/collections/{id}/position` with `{ parentId, index }` puts the collection
  (with everything below it) under `parentId` (null = top level) at `index` among its new
  siblings, renumbering that level. Same rules as moving through the edit dialog: not into itself,
  one of its sub-collections or a smart list. It answers with the whole list in its new order.
- **Pointer:** dnd-kit (already used by the cockpit) in the collection tree. The upper and lower
  quarters of a row drop before or after it, the middle half inside it (a smart list: after it);
  "All bookmarks" is the drop target for the top level and says so while dragging. Mouse after
  6 px, touch after a 300 ms press, so scrolling and tapping keep working. The link itself is not
  draggable (the browser's own link drag would interfere); the row is.
- **Keyboard:** Alt + arrow keys on a focused collection: up/down reorder, right moves it into the
  collection above (at its end), left takes it out of its parent (right after it). The focus stays
  on the moved collection; a screen-reader hint on the tree explains the keys. Not dnd-kit's
  keyboard sensor: that would add a second tab stop per row and English announcements.
- **Undo** in the confirmation message moves it back to its previous place.
- The place logic is a pure module (`apps/web/src/lib/collection-move.ts`) with unit tests.

## Consequences

- Bookmarks cannot be dropped onto collections yet; that can reuse the same drop targets later.
