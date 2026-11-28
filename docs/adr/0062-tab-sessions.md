# 0062 – Tab sessions

- Status: accepted
- Date: 2026-11-28

## Context

Roadmap phase 4: save and restore tab sessions, a session being a collection. Saving already
existed: "Save all tabs" in the extension (ADR 0031) asks for the optional `tabs` permission on
first use – the approach the maintainer chose for this item too.

## Decision

- **A session is a collection.** "Save all tabs" creates it; nothing new on the server.
- **Restore:** the popup's "Open a collection as tabs" lists the collections and opens the web
  links of the chosen one (up to 100, newest first; notes and uploads are skipped) in a new
  window with `windows.create({ url: [...] })`, which needs no permission.
- No "close the tabs after saving" (OneTab style) for now: it would need the tab ids and is easy
  to add later.

## Consequences

- `HortClient.collectionUrls` reads one page of `GET /bookmarks?collectionId=…`.
