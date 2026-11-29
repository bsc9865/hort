# 0078 – Security review before 1.0

- Status: accepted
- Date: 2026-11-29

## Scope

The attack surface added since the last review: Floccus/WebDAV (ADR 0069), MCP (0053), mail
inbox and password reset (0066), uploads (0060), the extension's sync and live-page highlights
(0070, 0071), image colors (0072), plus request handling in general.

## Findings and fixes

1. **No limit on request bodies (high).** Outside uploads and imports, every JSON body was read
   into memory whatever its size – also without signing in (e.g. `POST /api/auth/login`), so one
   client could exhaust the server's memory. Now every request body is capped at 4 MB before a
   route reads it (`REQUEST_TOO_LARGE`, 413); uploads and imports keep their own limits.
2. **Uploaded files of other accounts via import (medium).** Files are stored once per content
   (SHA-256); a Hort JSON import took the hash from the file as it was, so someone who knew the
   hash of another person's file (e.g. from their export) could link and download it. Imports now
   link a file only if the importing account already has it; otherwise the bookmark is imported
   without its file. (Restoring a whole instance copies the database and is not affected.)
3. **Floccus endpoint read bodies before checking their size, helper files unlimited (low).**
   Bodies are now capped at 20 MB before reading; at most 20 helper files of 16 KB per account.
4. **Mail inbox (low).** HTML mails were turned into text with regular expressions that crafted
   mails could slow down for a long time; they are now parsed (linkedom), without styles and
   scripts (no tracking-pixel URLs as bookmarks). New inbox addresses use a 96-bit token
   (before: about 60 bits); existing addresses keep working until rotated.

## Checked without findings

API tokens (high entropy, scoped, also for `/dav` and `/mcp`; MCP refuses cookie sessions);
rate limits on sign-in, two-factor, password reset, public shares and feeds; uploads (sandboxed
CSP, `nosniff`, cleaned file names, owner-only); the extension (the page never sees the token,
messages are validated, the highlighter runs only on request; the sync works with the person's
own token); `PUT /bookmarks/{id}/color` (owner and type checked, value validated).

## Consequences

Tests cover each fix (`app.test.ts`, `floccus.test.ts`, `roundtrip.test.ts`, `mail.test.ts`).
