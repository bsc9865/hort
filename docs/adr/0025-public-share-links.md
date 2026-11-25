# 0025 – Public read-only share links

- Status: accepted
- Date: 2026-11-25

## Context

Phase 1 asks for a public read-only link to a collection or cockpit tab, with optional
password and expiry. Visitors have no account; the owner's other data must stay private.

## Decision

- **Table `shares`**: owner, kind (`collection` | `tab`) with exactly one target column
  (CHECK constraint, cascade when the target is deleted), token, `permission` (only `view`
  until multi-user), password hash (Argon2id), expiry, view counter, and two options:
  include sub-collections (default on) and show notes and tags (**default off** — notes are
  often private).
- **Token**: 24 random bytes, stored **readable** so the owner can copy the link again at any
  time. A hash would protect little: whoever reads the database already has the bookmarks.
- **Public API** (`/api/public/shares/{token}`, no sign-in) returns only what a visitor may
  see: titles, addresses, descriptions, share-scoped favicon URLs; never ids, the owner,
  trashed links, preview images, or other collections. Tab shares show active links only,
  like the cockpit. At most 5,000 links (`truncated` flag).
- **Password**: sent once to `/unlock`, which returns a signed grant (HMAC-SHA256 with a random
  instance secret in `instance_settings`) valid 12 hours. The signature includes the password
  hash, so changing or removing the password ends all open grants. The grant travels as
  `?access=` (page and favicons) and is kept in `sessionStorage` on the visitor's side.
- **Same answer for everything gone**: unknown, expired, revoked and deleted-target links all
  return 404. Rate limits: 120 views/min per IP, 10 password attempts per 15 min per IP and link.
- **Privacy headers** on `/s/*` and `/api/public/*`: `X-Robots-Tag: noindex, nofollow` and
  `Referrer-Policy: no-referrer`; links open with `rel="noopener noreferrer"`.
- **Not exported**: shares, like API tokens, are access grants, not data. Importing a backup on
  another instance must not revive old links.

## Consequences

- The public page `/s/{token}` is part of the SPA (served without the signed-in layout).
- Editable shares and members with roles build on the same table in phase 2.
