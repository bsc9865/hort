# 0079 – Offline reading in the PWA

- Status: accepted
- Date: 2026-11-29

## Context

ADR 0075 named offline reading the largest gap of the PWA compared to native apps. The service
worker (ADR 0024) deliberately kept all personal data out of the cache.

## Decision

- **Opt-in per device**, off by default: Settings → "Read offline". It is a device setting
  (browser storage), because it puts personal data on that device.
- What is kept: the reader view of **pinned** and **unread** bookmarks with an archived copy,
  pinned first, up to 100. The page fetches them with the normal API and stores them in Cache
  Storage (`hort-offline-v1`) with a small index; refreshed on app start at most every six hours
  and with "Update now". Articles that drop out of the set are deleted.
- The service worker answers `GET /api/bookmarks/{id}/reader` from that cache **only when the
  network fails**; with a connection the server's answer is used as always. All other API
  requests stay uncached.
- `/offline` lists the kept articles from the cache, without the server; the "can't reach the
  server" page links to it, and the reader opens without the sign-in check while offline.
- **Signing out deletes** the cache and turns the setting off.

## Consequences

- Images in articles load only online (the reader text is what is kept).
- Reading progress and read state are not saved while offline.
