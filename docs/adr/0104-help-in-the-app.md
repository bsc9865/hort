# 0104 – Help in the app: built-in guides, help buttons and a short tour

- Status: accepted
- Date: 2026-12-19

## Context

The user and administrator guides lived only on GitHub, so help meant leaving the app – and in
the desktop and iPhone app, or without a connection, it meant no help at all. New people, such as
those joining through an invite, got no introduction beyond the welcome card of an empty cockpit
(ADR 0091). The maintainer asked for the guides everywhere, help at every setting and a short
introduction to the basics (sorting, drag and drop) with animations.

## Decision

- **Guides ship with the app.** The four guides (`docs/user-guide*.md`, `docs/admin-guide*.md`)
  are bundled into the web build as lazily loaded chunks (about 40 KB each) and shown on a
  **Help** page (`/help`): contents, chapters, search over all sections, in the interface's
  language. The administrator guide is a second tab for administrators only. They stay the one
  source: what is in `docs/` is in the app, matching the installed version, offline included.
- **Same anchors as GitHub.** Headings are split into chapters (##) and sections (###) with
  GitHub's anchors, so links between the guides keep working inside the app; a test resolves
  every anchor link in all four guides. Links to other documents open on GitHub at the tag of
  the installed version.
- **One renderer.** The note renderer gains opt-in options for trusted text – tables, real
  headings, `<kbd>`, soft line breaks and its own link handling; notes keep their behavior
  (no tables, no tags, links limited to http(s) and mailto).
- **Ways in:** **Help** in the account menu and at the top of Settings (phones), the <kbd>?</kbd>
  key and the command palette.
- **Help buttons** next to settings and on the main pages open the matching section in a side
  panel, so nobody loses their place; a typed table maps each button to its section and a test
  checks that every mapped section exists in both languages.
- **A short guided tour** for new accounts, on the real interface, with small drawn animations
  for drag and drop and sorting (still frames with reduced motion). Its state is kept in the
  account's settings, so it shows once per account, not per device; it can be skipped and
  restarted from the help page. Built without a new dependency.

## Consequences

- Guide changes reach the app with the next release; the guides must keep reading well on their
  own and inside the app (no HTML beyond `<kbd>`, links between guides by anchor).
- The web build grows by four lazily loaded chunks; the first page load does not change.
