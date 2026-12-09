# 0095 – Archiving pages behind a login from the browser

Status: accepted (2026-12-09)

## Context

Hort archives pages from the server in a fresh browser context without cookies (ADR 0021): good
for privacy and safety, but pages behind a login or paywall – intranets, newspapers, forums –
only yield their login page. Linkwarden offers "upload page from browser" and SingleFile.

## Decision

- **Opt-in per save in the extension:** "Archive the page as I see it", off by default. When
  ticked, the extension reads the current tab's HTML (`scripting` with `activeTab`, after the
  person's click) and sends it to `POST /api/bookmarks/{id}/archive/page` (at most ~3.9 MB, the
  JSON request limit).
- **The server keeps its pipeline:** the page waits in `archive/.incoming/<id>.html` (removed when
  used, or by the archive sweep after an hour) and the regular archive job opens the bookmark's
  address in the archive browser, but serves the sent HTML for the main document. Images,
  styles and fonts still load through the SSRF proxy, then the usual single-file HTML,
  screenshot, optional PDF, reader view and full text are made. Exclusion list and address check
  do not apply to such a capture – it was asked for explicitly and the address is not fetched.
- **No cookies leave the browser.** Only the page markup is sent; resources that need the login
  may be missing from the copy, the text is kept.
- Archived HTML is served with the existing sandbox CSP, like every archive copy.

## Consequences

- The privacy policy and the store justification mention that the page content goes to the
  person's own server when the box is ticked; it may contain personal information shown on that
  page.
- Pages larger than the limit fall back to telling the person the copy failed; the bookmark is
  saved anyway.
