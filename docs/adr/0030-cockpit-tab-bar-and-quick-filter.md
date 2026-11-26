# 0030 – Cockpit tab bar and quick filter

- Status: accepted
- Date: 2026-11-26

## Context

The roadmap asks for a dynamic tab bar for many tabs and a quick filter on the dashboard. With
many tabs the wrapping tab row grew to several lines and pushed the groups down; finding one link
among dozens of groups meant scanning by eye.

## Decision

- **One row of tabs** that scrolls sideways (WAI-ARIA tabs pattern unchanged: one tab stop, arrow
  keys, Home/End). The selected tab is always scrolled into view. When the tabs do not fit
  (measured with a `ResizeObserver`), an **"All tabs (n)"** button opens a searchable list of all
  tabs; Enter picks the first match, Escape closes and returns focus. Drag & drop of tabs and
  dropping links on tabs work as before.
- **Quick filter** above the tabs (`F` focuses it): every typed word must appear in a link's
  title, address or group name, case- and accent-insensitive (plain substring match – fuzzy
  letter gaps produce too many surprising hits in a filter). Groups without matches are hidden;
  each tab shows its number of matches; a status line counts matches here and in other tabs.
  When the current tab has none, buttons jump to tabs that have some. Enter opens the first
  visible link, Escape clears the filter.
- **No drag & drop while filtering**: reordering a filtered view would be ambiguous.
- Client-only: the cockpit is already loaded in one request, so filtering needs no API.

## Consequences

- The filter is not kept in the URL; it is a momentary tool, cleared on reload.
