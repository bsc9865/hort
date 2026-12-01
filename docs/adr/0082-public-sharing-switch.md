# 0082 – Switch for public links and feeds

- Status: accepted
- Date: 2026-12-01

## Context

Public share links (ADR 0025) and RSS feeds (ADR 0057) make content reachable without signing
in. Companies that keep internal information in Hort want to forbid that for everyone.

## Decision

- Two instance settings for administrators (**Settings → Public links and feeds**,
  `GET`/`PUT /admin/sharing`): `publicLinks` and `publicFeeds`, both on by default.
- Switched off: creating a link or feed fails with `SHARING_DISABLED` (403); the public
  endpoints answer 404 as if the link did not exist. Links and feeds are **kept**, so switching
  back on restores them without anyone having to share again.
- The setting is part of `GET /auth/status` so the share and feed dialogs can explain why they
  offer nothing new; existing links can still be revoked there.
- Sharing between accounts (shared collections with roles, ADR 0043) is not affected – it needs a
  sign-in.

## Consequences

- One more check per public request (one small settings read).
