# 0100 – Dragging bookmarks onto collections

Status: accepted (2026-12-12)

## Context

Collections can be rearranged by drag and drop (ADR 0098), but putting bookmarks into one still
needed the edit dialog or **Select → Collection…**. Dragging an entry onto a folder is what people
try first.

## Decision

- **The browser's own drag**, not dnd-kit: the title link and picture of an entry are already
  draggable. A `dragstart` handler on the list adds the ids as `application/x-hort-bookmarks`
  (validated with Zod on drop), so the address still drops into other tabs and apps as before,
  and the list needs no extra sensors, handles or tab stops. Text in an entry stays selectable.
- **Drop on a collection row** in the sidebar (not on a smart list, which is a search). Dropping
  **moves** (bulk `move`: afterwards only in that collection), as in a file manager; with
  Alt/Option held it **adds** (bulk `addToCollection`) and the cursor shows a copy. Both are the
  existing undoable bulk operations, so no new API and no audit-log migration.
- **Selection:** while selecting, dragging a selected entry takes the whole selection along.
- Resting 700 ms on a closed collection opens it, so sub-collections can be reached.
- The confirmation message names the collection and the number of bookmarks and offers **Undo**.
- Not from the trash. Touch devices and the keyboard keep **Select → Collection…** (native drag
  and drop is mouse-first; the tree's own long-press drag stays for collections).

## Consequences

- Collections and bookmarks use two drag mechanisms side by side; they do not interfere because
  dnd-kit listens to pointer events and the bookmark drag to HTML drag events.
- A bookmark in several collections leaves all of them on a plain drop; the message says so
  ("Moved … to …"), Alt keeps them, and Undo restores them.
