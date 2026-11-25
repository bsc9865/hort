# 0019 – Tag editing with suggestions, Markdown notes without a dependency

- Status: accepted
- Date: 2026-11-25

## Context

Phase 1 asks for tags with autocomplete and notes in Markdown. Tags existed in the schema but
could only be created by imports.

## Decision

- **Tags by name in the bookmark API.** `POST/PATCH /bookmarks` take `tags: string[]`; names are
  normalized (trimmed, whitespace collapsed, ≤ 100 chars, ≤ 100 per bookmark), matched to existing
  tags case-insensitively with JavaScript's Unicode-aware `toLowerCase` (SQLite's `lower()` is
  ASCII-only) and created when missing. `PATCH` replaces the list; links from AI/rules that the
  user removed go as well. FTS triggers keep `tag:` search current.
- **`GET /tags?q=`** suggests tags: exact, then name prefix, then word-start matches, ordered by
  use (trash excluded). Matching runs in JavaScript over the user's tags (hundreds at most).
- **Tag input** follows the ARIA 1.2 combobox pattern (`aria-activedescendant`, listbox below the
  field): Enter or comma adds, pasting "a, b" adds several, Backspace removes the last chip,
  Escape closes the suggestions without closing the dialog. Tag chips in the list link to
  `tag:` searches.
- **Markdown notes are rendered by a small in-house renderer** (`apps/web/src/lib/markdown.tsx`)
  that builds React elements directly: paragraphs, headings (as bold text, to keep the page
  outline), lists, quotes, code, emphasis, links. Raw HTML is never interpreted and links are
  limited to http(s)/mailto. This avoids a new runtime dependency and an HTML sanitizer.

## Consequences

- No tables, footnotes or images in notes for now; if users need full CommonMark/GFM, revisit with
  a well-maintained parser that renders to React without `dangerouslySetInnerHTML`.
- Renaming, merging and deleting tags come with bulk tag management (phase 2).
