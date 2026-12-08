# 0092 – Several servers in the desktop and iPhone app

Status: accepted (2026-12-08)

## Context

People keep work and private bookmarks on separate Hort servers (issue #1). In a browser that
already works: each server has its own address and session. The desktop and iPhone app
(ADR 0083, 0087) knew exactly one server. Changing it signed out and dropped the cache, so
switching between two meant signing in every time.

## Decision

- The app keeps a list of servers (`settings.json`: `servers` with id, origin and name, and
  `active`). The name is the host by default and can be changed ("Work", "Home").
- **Everything per server is kept apart.** The session of each inactive server lives in
  `servers/<id>/session` in the config folder; the cache folder has `servers/<id>/` for the
  query cache, the waiting offline changes (`outbox.json`) and the change feed cursor. Nothing
  of one server can reach another.
- The **active** server's origin (`serverUrl`) and session stay at the top of the config folder,
  where the proxy and the iPhone share extension read them; switching moves the session files.
  Old installations are adopted on the first start: their server becomes the first entry with
  its session and cache.
- **Switching** (`switch_server`) reloads the app's windows: the main window at `/`, the
  quick-find window where it was. No query, waiting change or other state of the previous
  server stays in memory.
- **Waiting changes do not block switching.** They stay with their server and are sent when it
  is active and reachable again; the server list shows how many wait, and removing a server
  with waiting changes says that they will be lost.
- **Removing** a server signs out there (best effort) and deletes its session and cache on the
  device. Removing the active one switches to the next; the last one leaves the app at the
  setup page.
- **Where to switch:** a "Server: …" menu in the header (only with more than one server, so it
  is always clear where things are saved), the command palette, the tray menu on computers and
  the sign-in page. Settings → Apps & devices lists the servers with Switch, Rename and Remove
  and leads to "Add server" (`/connect?add`).
- The share extension writes the server into links it queues offline; the app hands a queued
  link only to the server it was shared to (older entries without one go to the active server).

## Consequences

- No change to the server, its API or the export format; browsers are unaffected.
- One server is shown at a time; there is no combined view across servers.
- The Rust store tests cover adoption, switching, renaming, removing and the share queue; the
  web app has unit tests for the switcher and the list. The apps themselves are checked by hand
  (macOS, TestFlight), as end-to-end tests run in a browser.
