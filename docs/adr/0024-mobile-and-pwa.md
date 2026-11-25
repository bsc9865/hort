# 0024 – Mobile layout and progressive web app

- Status: accepted
- Date: 2026-11-25

## Context

Phase 1 asks for a responsive mobile web UI and an installable PWA (no app stores). An audit
on a 390 px screen showed: the header filled a quarter of the screen, the collection tree
pushed the bookmarks below the fold, filters took a screen of their own, and 14 px inputs made
iOS zoom in on focus.

## Decision

**Layout (below `md`, 768 px; desktop unchanged)**

- Bottom navigation (Cockpit, Library, Add, Settings) within thumb reach; the header keeps logo
  and search. Sign out moves to Settings → Account on phones.
- The collection tree opens as a full-screen panel; filters collapse behind a toggle showing
  how many are active. Dialogs are full screen with a sticky action bar (`DIALOG_ACTIONS`).
- Form fields are 16 px; safe-area insets for notch and home indicator (`viewport-fit=cover`).
- Cockpit tabs keep wrapping (all tabs stay visible) and the actions use compact buttons in
  one row instead of an overflow menu — simpler and fully accessible.

**PWA**

- `manifest.webmanifest`: standalone display, icons (192/512, maskable), theme colors.
- **Own service worker**, no Workbox/`vite-plugin-pwa` (no new dependencies). A small Vite
  plugin builds `src/sw/sw.ts` as `/sw.js` and injects the precache list (built shell plus
  icons/manifest) and a version derived from the content-hashed file names.
  - Navigations: network first, cached `index.html` when offline. Hashed files: cache first.
  - **`/api` is never cached**: no personal data in the browser cache, nothing stale.
  - Updates wait for the user ("A new version of Hort is ready — Reload"), then
    `skipWaiting` and one reload. The server sends `sw.js` and the manifest with `no-cache`.
- Offline: a banner while running; an offline start shows the shell with a translated
  "can't reach the server" page and a retry button (root `errorComponent`).
- Install: Settings → App offers the browser's install prompt where available (Chromium) and
  explains "Add to Home Screen" on iOS. Service workers need HTTPS or localhost.

**Web Share Target** (roadmap P2, nearly free with `/save` from ADR 0023): sharing a link from
an Android app opens Hort's save form. Many apps send the link inside `text`; `sharedLink()`
extracts it and uses the remaining text as title.

## Consequences

- Reading the cockpit offline would need caching API data; deliberately left for later (it
  would put links into the browser cache and needs an invalidation story).
- E2E tests cover a phone viewport (Pixel 7), the manifest, the share target and offline
  behavior with the real service worker.
