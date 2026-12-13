# 0096 – E-books (EPUB) from reader views

Status: accepted (2026-12-09)

## Context

Readeck and wallabag export articles as EPUB for e-readers (Kobo, Tolino, KOReader, Apple Books).
Hort keeps a clean reader view of every archived page but could only show it in the browser.

## Decision

- **Two exports:** one article (`GET /api/bookmarks/{id}/epub`, linked in the reader view) and a
  collection (`GET /api/collections/{id}/epub`, in the collection's "…" menu): one chapter per
  bookmark that has a reader view, sub-collections included, newest first, at most 300. Bookmarks
  without a reader view are left out; a collection without any answers 404.
- **Built without a dependency:** EPUB 3 with `mimetype` stored first, container, package
  document, navigation document and a small style sheet, zipped by the existing in-memory ZIP
  writer (which can now store entries uncompressed). The sanitized reader HTML is turned into
  well-formed XHTML by walking the DOM (linkedom): text escaped, void elements closed, only
  `href`, `src`, `alt` and `title` kept. Embedded images (data: URIs, as the archive stores them)
  become files of the book; images on other servers are dropped – e-readers are often offline
  and the book should not call out.
- The book's language is the person's language; titles come from the archive (or the bookmark).

## Not done (yet)

- **OPDS** (an e-reader browsing Hort's catalog itself) needs an authentication e-readers
  support, typically HTTP Basic – a new way to sign in, to be decided separately. Done in
  ADR 0103.
- Sending to e-mail-based services (Send to Kindle) – the e-mail feature could do it later.

## Consequences

- Hort's own EPUB text extraction (ADR 0067 follow-up) reads these books, which the tests use to
  check a round trip.
