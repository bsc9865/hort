# 0026 – Command palette

- Status: accepted
- Date: 2026-11-25

## Context

Keyboard-first is a core principle (CLAUDE.md); the roadmap asks for a command palette
(Ctrl/Cmd+K) for search and all actions.

## Decision

- **Own component**, no `cmdk` or similar (no new dependency): an ARIA 1.2 combobox with a
  grouped listbox (`role="group"` per section), focus stays in the input
  (`aria-activedescendant`), mouse is an extra.
- **Sources**: actions (navigation, add bookmark, settings sections by anchor, theme,
  language, sign out), collections (by path), cockpit tabs, and bookmarks from the search API
  (debounced, 8 results; Enter opens the link in a new tab). "Search library for …" is always
  offered for the typed text.
- **Matching**: `fuzzyScore` (lib/fuzzy.ts) — accent- and case-insensitive; exact > prefix >
  word start > substring > in-order letters for short words; every query word must match;
  keywords (synonyms, both languages where useful) count half.
- **Shortcut**: Ctrl+K / Cmd+K works while typing and toggles the palette; a "Commands" button
  in the header makes it discoverable. Single-key shortcuts stay disabled while typing.
- Native `<dialog>` fixes found on the way: a close event arriving after the dialog was
  reopened is ignored, and Escape reports the close synchronously (`cancel`), so toggles never
  act on stale state.

## Consequences

- New actions are added in one list (`CommandPalette.tsx`); later features (bulk actions,
  duplicate finder) plug in there.
