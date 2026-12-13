# 0069 – Floccus sync (WebDAV XBEL)

- Status: accepted
- Date: 2026-11-29

## Context

Roadmap phase 4: a Floccus-compatible endpoint, so Floccus users can sync to Hort. Floccus has
several backends; implementing the Nextcloud Bookmarks or Linkwarden APIs would mean mirroring a
large foreign API. Its "XBEL in WebDAV" backend only needs a file that is downloaded, merged
in the browser and uploaded again.

## Decision

- `/dav/<name>.xbel` (outside `/api`): `GET` builds XBEL from the library – collections (no smart
  lists) as folders, web bookmarks in each of their collections, the rest at the top –; `PUT`
  takes over the uploaded tree. Other names are tiny helper files per user (Floccus' lock file)
  in `floccus_files`. Basic auth with an API token as password (read tokens may only read).
- **Stable ids** (`floccus_ids`, migration 0033): one per collection and one per placement
  (bookmark in a collection, or at the top). Known ids are renamed or moved, new ids are created
  (an address already saved is reused; new bookmarks get metadata and on-save rules), missing
  ids are removed. A bookmark placed nowhere any more goes to the trash; removed folders are
  deleted as collections, their bookmarks stay.
- **Safety valve:** an upload removing more than half of the known items (and more than 20) is
  refused with 409. Floccus' client-side encryption cannot be supported (Hort must read the file).
- Not part of the sync: notes, uploads, smart lists, tags, notes text (XBEL has no place for
  them in Floccus' use).

## Consequences

- docs/floccus.md describes the setup; the API token settings show the address.
- Basic auth is only accepted on `/dav`; the rest of the API keeps tokens as Bearer and cookies.
  Since ADR 0103 it is shared with the OPDS catalog (`/opds`), including its limit on wrong
  tokens.
