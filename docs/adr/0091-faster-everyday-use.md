# 0091 – Faster everyday use

- Status: accepted
- Date: 2026-12-07
- Builds on [ADR 0088](0088-design-system.md)

## Context

A walk through Hort with a fresh account and a small import showed that the features are
there, but everyday use is slow: on a 1440 × 900 screen the library showed two bookmarks (one
on a phone), because the filters were always open and every entry had a row of five text
buttons; the library had nine tabs mixing views and tools.

## Decision

- **Compact layout, the new default**: one entry per bookmark in one list – title and
  description on the first line, site, date, collections and tags on the second, a full-text
  snippet when the search found the words in the archived page. Badges are reduced to what
  changes a decision (how a search hit was found, type, catalog, broken link). About ten
  bookmarks fit on a laptop screen. **List** (everything, as before) and **Cards** stay; a
  choice made before keeps applying. The trash always uses the list, which shows when entries
  are deleted and how to restore them.
- **Actions**: edit, add to cockpit, archive and trash appear as icon buttons when the pointer
  is over the entry or focus is inside it; they are hidden on screens without hover. A **…**
  menu button (WAI-ARIA menu pattern, own small component `Menu`, no new dependency) holds all
  actions, including the new **Mark as read / unread** and **Pin / Unpin**. A click anywhere
  else on the entry opens the link, as before.
- **Filters** are collapsed behind a **Filters** button on every screen size and open on their
  own while a filter is set. The layout switch and **Select** share that line.
- **Three views, one tools menu**: Library, Catalog and Trash stay tabs; Duplicates, Tags,
  Highlights, Rules, Ask, Rediscover and Tidy up move into a **Tools** menu.

- **Command palette**: when a found bookmark's name (or one of its words) starts with the typed
  text and no command, collection or tab does, the bookmarks come first, so <kbd>Enter</kbd>
  opens the best one; "Search library for …" follows the hits.
- **Words inside words**: German compounds hid bookmarks from prefix search ("funk" did not find
  "Amateurfunk"). When every term is a positive word of at least three letters (and the search
  is not limited to archived text), a second query finds bookmarks whose title, description,
  address or a tag name contains every word (`LIKE`, ASCII case-insensitive). They follow the
  full-text hits, newest first, with the words marked. A second query instead of one combined
  statement: an outer join on the FTS5 match made SQLite evaluate it per row (8 s for 10,000
  bookmarks); separately both stay at about 20 ms. An FTS5 trigram index would match inside
  archived text as well, but needs a second index with its own triggers – not worth it yet.
- **Getting started**: an empty cockpit without collections offers **Import bookmarks**; the
  import result offers **Build your cockpit from them** and **Show in the library**. "Create
  from collections" can put everything into **one tab with a group per collection** (the
  default for flat folders, as most browser exports are) besides a tab per collection; the API
  takes `mode: "oneTab"` with `tabName`. The cockpit opens the dialog from `/?create=from-collections`,
  which the import result and the command palette use.
- On touch screens the search field no longer shows the "/" shortcut.

## Consequences

- Most end-to-end tests keep checking the full list (their actions are visible buttons); a
  fixture option sets the layout per spec, and `59-compact-library` covers the compact one.
- Tags and collections in the compact line are at least 24 px high (WCAG 2.2 target size).
- The search performance budget includes an inside-words-only query.

## Follow-up: usability review (2026-12-08)

A walkthrough as a computer novice and as a power user (desktop and phone) led to these
changes:

- **Browser extension** gets its own block under Settings → Apps & devices (download, token,
  the address to enter); before, it was only mentioned next to API tokens.
- **Import** explains how to export from Chrome, Edge, Firefox and Safari; the other services
  and Hacker News are folded away. "Netscape HTML" is shown as "Browser bookmarks (HTML)".
- **Empty categories** (Notifications, AI) say that the server has not set the feature up and
  point admins to the administration; with AI switched off on the server, the AI category is
  gone, as the principle "disabling AI removes all AI UI" asks.
- **Link check**: an entry page (`/`, no query) that moves within its own site (ignoring
  `www.`) counts as ok, so deepl.com → deepl.com/en no longer shows a redirect note. A deep
  link that lands elsewhere on the site is still reported – often a removed page sent to the
  home page. The web app applies the same rule to results stored before.
- **iPhone app**: links for a new tab and `window.open` go to the system browser through the
  app (WKWebView on iOS ignores them).
- Smaller fixes: titles truncate on phones, address errors clear while typing, plurals,
  `accent-color`, a light tile behind site icons in dark mode, "Smart List" → "Intelligente
  Liste" in German.

**Shorter add dialog** (decided afterwards): address, title, tags, collections and the cockpit
group stay visible; description, note, reminder, page watching and library/catalog wait behind
**More options**. The choice is remembered per browser (`hort.bookmarkFormMore`), and editing a
bookmark that uses one of them opens the section. The description from the preview is still
saved when the section stays closed.

**Cockpit links** (decided afterwards): every link has its own "…" menu (Edit, Move to another
group…, Move to catalog, Remove from the cockpit with Undo), next to the link rather than inside
it, so the link stays one plain anchor; pressing the menu does not start a drag. "Add link"
takes an address or a name: a name searches the library (`GET /bookmarks?q=`) and offers up to
six saved bookmarks; Enter takes the first. The group dialog's delete button says "Delete
group…".

**Welcome screen**: an account with no bookmarks, collections or cockpit tabs sees "Welcome to
Hort" instead of the empty cockpit – one line each on cockpit, library and catalog, and three
ways to start: bring the browser's bookmarks (highlighted, it is the usual start), save a first
page (opens the add dialog through a window event the app shell listens to) and start empty
(a new tab). It disappears as soon as anything is saved.
