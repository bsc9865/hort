# 0090 – Settings in categories, one logo everywhere

- Status: accepted
- Date: 2026-12-06
- Builds on [ADR 0088](0088-design-system.md)

## Context

The settings page had grown to more than twenty sections in one long column (more for
administrators). The apps showed different, partly outdated icons: the web app and the
extension an amber "H", the desktop and iPhone apps icons generated from the old web icon.

## Decision

- **Settings in categories**: Appearance, Bookmarks, Import & export, Notifications, AI, Apps &
  devices, Sharing, Security & API, Account and – for administrators – Administration. On a
  computer the categories are a list on the left and one category is shown at a time; on a
  phone the list comes first and a category opens on its own page with a way back. The
  category is in the URL (`/settings?section=data`), so it can be linked and the back button
  works; anchors of single settings (`/settings#api-tokens`, used by the command palette and the
  trash) open their category. The sections themselves are unchanged.
- **Logo**: variant A of the proposals – a petrol rounded square with a white "H" and an amber
  centre (the "treasure"), next to the lower-case word "hort" in Bricolage Grotesque. Fixed
  colors in every theme and accent, so it is recognizable.
- **One source for every icon**: `scripts/brand-icons.mjs` draws the mark and renders the web
  favicon, PWA icons (maskable with the mark in the safe zone, Apple touch icon full-bleed), the
  extension icons and the sources for `tauri icon` (rounded tile for Windows and Linux, the
  macOS icon grid with its margin, full-bleed without alpha for iOS). The sign-in pages, the
  public share pages, the extension and the README show the mark as well.

## Consequences

- Tests and guides refer to settings by category ("Settings → Security & API → API tokens").
- Changing the logo means changing one drawing and running the script.
