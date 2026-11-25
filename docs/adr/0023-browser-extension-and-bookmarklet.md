# 0023 – Browser extension and bookmarklet

- Status: accepted
- Date: 2026-11-25

## Context

Phase 1 needs saving the current page from the browser with title, tags, note and a target
(collection, catalog, cockpit group), plus a bookmarklet as a fallback for any browser.

## Decision

**Bookmarklet → `/save` page.** The bookmarklet opens `/save?url=…&title=…` of the user's
instance in a small popup (or the same tab when popups are blocked). The page is the normal
save form, prefilled, using the regular session — no tokens, no extra permissions. Signed-out
users sign in first and come back. The form can now also place a new bookmark in a cockpit
group (cockpit links are always active, so "catalog" is disabled then). React refuses
`javascript:` URLs in JSX, so the settings page sets the link's `href` after mount.

**Extension (`apps/extension`, WXT, Manifest V3 for Chrome/Edge and Firefox).**

- Popup: title, tags (chips with a native `datalist` for suggestions), Markdown note,
  collections (filterable checkboxes), library/catalog, optional cockpit group. Ctrl/Cmd+Enter
  saves. Already saved URLs (`GET /bookmarks/lookup`, normalized, without fetching the page)
  switch the popup to updating the existing bookmark instead of creating a duplicate.
- Connection: the user enters the server address and an API token (ADR 0022) on the options
  page. Host access is requested at runtime for exactly that origin (`optional_host_permissions`);
  the only install-time permissions are `activeTab` and `storage`. Settings live in
  `storage.local` (not synced). Requests omit cookies.
- Shares Zod schemas (`@hort/shared`) and translations (`@hort/i18n`) with the web app; its
  own small components and a copy of the design tokens, so it never depends on the web build.
  Every response is validated.
- Built in CI (`pnpm --filter @hort/extension zip`, uploaded as an artifact). E2E tests load
  the unpacked build in full Chromium; that build alone (`HORT_E2E_ORIGIN`) gets host access to
  the test server at install, because automation cannot answer permission prompts.

**Not now**: store publishing (needs the maintainer's developer accounts), Safari (Xcode
conversion), automatic token hand-over from Hort to the extension, new-tab page and omnibox
(later roadmap items).

## Consequences

- New devDependency `wxt` (only for the extension; the Docker image does not contain it).
  React integration uses `@vitejs/plugin-react` directly instead of `@wxt-dev/module-react`
  (one dependency fewer, same result).
- Bookmarks saved by the extension have `source: extension`; the bookmarklet uses `web`.
