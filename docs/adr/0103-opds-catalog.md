# 0103 – OPDS catalog for e-reader apps

- Status: accepted
- Date: 2026-12-13

## Context

ADR 0096 made e-books (EPUB) of articles and collections, but they had to be downloaded in a
browser and copied to the e-reader. E-reader apps (KOReader, Thorium, Moon+ Reader, FBReader,
Panels) can browse an OPDS catalog and download from it themselves. They cannot use Hort's
session cookie or send a Bearer header; what they all support is HTTP Basic.

## Decision

- **OPDS 1.2** (Atom) at `/opds`, outside `/api` like Floccus' `/dav` (ADR 0069): OPDS 2 (JSON)
  is still rare in readers. A navigation root offers **Newest articles**, **Unread** and
  **Collections**; collection pages list sub-collections, offer the whole collection as one book
  (normal collections, ADR 0096 rules) and the articles; smart lists show their search results;
  `/opds/search?q=` uses Hort's search syntax, announced by an OpenSearch description and a
  search template link. Pages of 50, links absolute (from the public origin), titles in the
  person's language.
- **Only articles with a reader view**, trash excluded, scoped to the token's owner; each entry
  downloads its EPUB (`/opds/bookmarks/{id}/epub`, `/opds/collections/{id}/epub`) built by the
  existing code and links the original page. Notes and uploads are not listed. Downloads do not
  change the read state – the catalog is read-only.
- **Sign-in: HTTP Basic, any user name, an API token as password** – the Floccus scheme, now one
  shared middleware (`auth/basic.ts`). The account password is never accepted, so a device
  setting cannot get past two-factor sign-in, and each device has its own revocable token whose
  "last used" date shows in the token list. A read token is enough; the settings create one
  named "E-reader" in one click. Basic is only accepted on `/opds` and `/dav`; `/api` ignores it.
- **Wrong tokens are counted** per client address: after 20 within 15 minutes, further wrong
  attempts get 429 until the window ends (a right token still passes). Applies to `/dav` too.
- Not in the OpenAPI description: like `/dav`, it is a protocol for other programs, documented in
  `docs/opds.md`.

## Consequences

- The Vite dev server does not proxy `/opds`; test it against the server port.
- Possible later: OPDS 2, marking a book read when downloaded, covers from preview images.
