# 0031 – Save all tabs and the cockpit as new-tab page

- Status: accepted
- Date: 2026-11-26

## Context

Two roadmap items for the browser extension: save all open tabs of a window at once, and the
cockpit as the browser's new-tab page. Both need more than the extension's minimal permissions
(`activeTab`, `storage`, the user's own server). Defaults were agreed with the maintainer.

## Decision

- **Save all tabs**
  - The `tabs` permission (Chrome warns "read your browsing history") is **optional** and
    requested on the first click on "Save all tabs"; users who never use it never see it.
  - The popup lists the current window's http(s) tabs, each address once, at most 100. Already
    saved addresses are found with the new `POST /api/bookmarks/lookup` (many URLs) and start
    unticked.
  - Saving uses the new `POST /api/bookmarks/batch`: one transaction, shared tags and
    collections, optionally a new top-level collection (default "Tabs of <date, time>"),
    duplicates skipped on the server, metadata fetched in the background as usual.
- **Cockpit as new tab**
  - `chrome_url_overrides.newtab` cannot be optional, so the extension is built in **two
    variants** from the same code (`HORT_NEWTAB=1`): "Hort" and "Hort – cockpit new tab" (own
    Firefox id). Users install one of them.
  - The page renders the cockpit itself with the API token (read scope suffices) instead of
    embedding or redirecting to the web app: an iframe would not get the session cookie, and a
    redirect puts the server address into the address bar.
  - Read-only: tabs, groups, links with colors, columns and alphabetical sorting; the quick
    filter from the web app (`filterGroups` & co. moved to `@hort/shared`). Links open in the
    same tab, like on a start page.
  - The last cockpit and the favicons (data URLs; assets need the token, so `<img src>` cannot
    load them) are cached in `storage.local`: instant display, offline fallback with a notice,
    refresh in the background. The selected cockpit tab is remembered.

## Consequences

- CI publishes four extension packages (two variants × Chrome/Firefox).
- Editing stays in the web app ("Edit in Hort"); the new-tab page never writes.
- Closing the saved tabs afterwards is left for later.
