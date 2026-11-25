# 0014 – Cockpit drag & drop with dialog-based keyboard alternatives

- Status: accepted
- Date: 2026-11-25

## Context

Links, groups and tabs must be reorderable by drag & drop (roadmap P1) _and_ by keyboard
(WCAG 2.2: 2.1.1 Keyboard, 2.5.7 Dragging Movements). A cockpit holds hundreds of links;
keyboard dragging libraries make every draggable an extra tab stop. The strict CSP forbids
libraries that inject `<style>` elements (see ADR 0011).

## Decision

- **dnd-kit** (`@dnd-kit/core`, `@dnd-kit/sortable`; stable 6.x/10.x) – it positions elements
  only via the `style` property, which the CSP allows. Verified: no `<style>`/CSSOM injection.
- **Pointer and touch only**: mouse drags start after 6 px (plain clicks still open links),
  touch after a 250 ms press (swiping still scrolls). Native link dragging is disabled on the
  anchors. Draggables do not get dnd-kit's keyboard attributes, so the tab order stays one
  stop per link.
- **Keyboard alternatives in the edit dialogs** (also robust with screen readers): links ↑/↓
  and "move to group", group up/down within its column and moving to another tab/column, tab
  position, and a per-group sort mode. dnd-kit's live-region announcements are translated.
- **Drop rules** (custom collision detection per draggable type): links → links, group drop
  zones or tabs (dropping on a tab appends to its first group); groups → groups or columns;
  tabs → tabs. A bookmark is never placed twice in one group.
- **Optimistic updates**: pure functions (`lib/cockpit-order.ts`, unit-tested) compute the new
  order; the query cache updates at once, the API call follows, and the cockpit reloads from
  the server afterwards (on failure an error is shown).
- **API**: `PUT /dashboard/tabs/order`, `PUT /dashboard/tabs/{id}/layout`,
  `PUT /dashboard/groups/{id}/items` (also moves listed links into the group),
  `PATCH` group `tabId`/`sortMode` and item `groupId`.
- **Alphabetical groups** (`sortMode: alpha`) are sorted by the client with `Intl.Collator`
  in the UI language; the stored manual order is kept for switching back.

## Consequences

- Touch dragging is implemented but only covered by desktop E2E tests so far.
- Live cross-group previews while dragging are intentionally simple (the overlay floats and
  the target highlights) – less code, no layout jumps.
