# 0075 – Assessment: native mobile apps

- Status: superseded for iOS by [ADR 0087](0087-iphone-app.md)
- Date: 2026-11-29

## Context

Roadmap phase 4: native mobile apps, "only if the PWA proves insufficient". Today: the PWA
installs on Android, iOS and desktop; Android receives shared links through the Web Share
Target; iOS saves through a Shortcut (docs/ios-shortcut.md).

## Findings – what the PWA cannot do

- **iOS Share menu**: web apps cannot appear there; the Shortcut covers it with a one-time
  setup.
- **Offline**: the PWA needs the server; reading saved pages offline needs a cache of the
  archive (possible in a service worker, not built yet).
- **Background work**: no background sync or reliable push on iOS web apps for reminders and
  digests (mail covers digests, ADR 0066).
- Everything else – library, cockpit, reader, search, highlights – works the same in the PWA.

## Recommendation

No native app for now. Each app is a second and third client to build, review in app stores
(with accounts, fees and review rules that clash with "no gating"), and keep in step with the
API. The gaps above are small:

1. Offline reading in the PWA (cache the reader view of recent and pinned bookmarks) closes the
   largest one and benefits every platform – built, see ADR 0079.
2. If users still ask for a native share extension on iOS, a minimal **share-only** app
   (Swift, one screen: server address + token, saves via `POST /api/bookmarks`) is the next
   step – not a full app.
3. A full native app only with a maintainer for it; the API is complete enough to build one
   (OpenAPI spec in `docs/openapi.json`).
