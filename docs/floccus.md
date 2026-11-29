# Syncing browser bookmarks with Floccus

[Floccus](https://floccus.org) is a browser extension (Chrome, Firefox, Edge, mobile) that syncs
the browser's bookmarks with a server. Hort offers the "XBEL in WebDAV" backend.

## Setup

1. In Hort: **Settings → API tokens**, create a token with **read and write** access.
2. In Floccus: add a profile of type **XBEL in WebDAV** with
   - **Server URL:** `https://<your-hort>/dav`
   - **Bookmarks file path:** `bookmarks.xbel`
   - **User name:** anything (e.g. your e-mail)
   - **Password:** the token
   - **Passphrase (encryption):** leave empty – Hort has to read the file.
3. Choose the browser folder to sync (or all bookmarks) and sync.

## What happens

- Hort's collections are folders, bookmarks in several collections appear in each folder,
  bookmarks without a collection sit at the top. Smart lists, notes and uploaded files are not
  part of the sync.
- Changes in the browser are taken over on the next sync: new bookmarks (an address you already
  saved is reused), renamed and moved bookmarks and folders, removed ones.
- **Removed in the browser** means: the bookmark leaves that collection; one that is in no
  collection any more goes to the **trash** (30 days to restore). Removed folders become removed
  collections (the bookmarks stay).
- As a safety measure Hort refuses an upload that would remove more than half of the synced
  items (and more than 20) – for example after a wrong folder was chosen in Floccus.
- A read-only token lets Floccus download but not upload.
