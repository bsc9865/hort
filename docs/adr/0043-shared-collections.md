# 0043 – Shared collections with roles

- Status: accepted
- Date: 2026-11-27

## Context

Second part of the multi-user roadmap item (after ADR 0042): people on the same instance work on
collections together, with the roles viewer, editor and admin. Every query in Hort is scoped by
`userId`, so sharing must not loosen that for the rest of the app.

## Decision (with the maintainer)

- **The owner owns everything in a shared collection.** Editors add bookmarks into the owner's
  account; tags of shared bookmarks are the owner's tags. Exports, duplicates, search and webhooks
  stay per account and simply work for the owner.
- **Members see shared collections apart** ("Shared with me" in the sidebar, page
  `/shared/{id}`), never mixed into their own library, search, tags or export.
- **Table `collection_members`** (collection, user, role, added by). A membership on a collection
  covers its sub-collections; the strongest role along the ancestors wins.
- **Roles**: viewer reads; editor also adds, changes (title, address, note, tags) and removes
  bookmarks; admin also manages members. The owner can do all of it. Members are added by the
  email of an existing account (invite people first, ADR 0042); anyone can leave.
- **Separate API** under `/shared/{id}/…` and `/collections/{id}/members`, all checked by one
  access function (`collectionAccess`). The existing bookmark endpoints stay owner-only, so a
  member can never reach other bookmarks of the owner.
- **Removing** a bookmark from a shared collection takes it out of that collection (and its
  sub-collections); if it is in no other collection of the owner, it goes to the owner's trash,
  where the owner can restore it for the retention period.
- Collection listings for the owner carry `memberCount`; clients that do not know the field (older
  extensions) ignore it.

## Consequences

- No per-member tags or notes on shared bookmarks; members who want their own copy save the
  address into their own library.
- Cockpit tabs are not shared this way (public read-only links exist, ADR 0024).
