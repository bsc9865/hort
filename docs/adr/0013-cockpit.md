# 0013 – Cockpit: data model, rendering and conversion from collections

- Status: accepted
- Date: 2026-11-25

## Context

The cockpit is the daily start page: tabs → groups → links in 1–6 columns, as in Bookmark
Ninja. It must render 500 links in under a second, stay keyboard accessible, and the
structure of an imported Bookmark Ninja export (tab → group → link folders) should become a
cockpit without manual work.

## Decision

- **Tables** `dashboard_tabs` (name, color, columns 1–6, order), `dashboard_groups` (tab,
  name, color, column, order) and `dashboard_items` (group, bookmark, color, order). Items
  reference bookmarks – never copies – so edits in the library show up everywhere; a bookmark
  may sit in several groups (once per group). Every table carries `user_id` for direct
  scoping. Deleting tabs/groups keeps the bookmarks; trashed bookmarks are hidden and come
  back when restored.
- **One request** (`GET /api/dashboard`, three SQL queries) returns the whole cockpit. A real
  export (5 tabs, 107 groups, 669 links) renders its largest tab (444 links) in ~125 ms;
  the E2E budget test asserts 500 links < 1 s (measured: ~70 ms).
- **Columns are explicit** (each group has a column, Ninja-style), not masonry; groups whose
  column exceeds the tab's count are shown in the last column instead of being moved.
  Small screens stack the columns.
- **Fixed palette** of 10 colors used only as accents (tab dot, group stripe, link dot);
  text keeps theme colors, so contrast is independent of the chosen color.
- **Selected tab in the URL** (`/?tab=…`) – bookmarkable, ready for a new-tab page.
- **WAI-ARIA tabs pattern** (one tab stop, arrows/Home/End with automatic activation).
- **Editing via dialogs**: tab (name, color, columns, delete), group (name, color, column,
  per-link color and removal, delete), add link (URL with server preview; an already saved
  bookmark is reused). Destructive deletes use a two-step confirmation.
- **Conversion**: `POST /api/dashboard/from-collections` – each chosen collection becomes a
  tab, child collections become groups (deeper levels folded in), groups are distributed over
  up to four columns. Collections stay unchanged.
- **Focus management**: dialogs and the route announcer restore focus asynchronously, so both
  only do so if the user has not moved focus elsewhere in the meantime (found by E2E tests).

## Consequences

- Drag & drop and alphabetical sorting follow in delivery B (reorder endpoints, dnd-kit).
- The relation to the catalog status (P1 "one click in/out of the cockpit") is defined with
  the catalog feature.
