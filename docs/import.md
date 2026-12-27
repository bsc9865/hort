# Importing from other tools

**Settings → Import** takes the export file of another tool. The format is recognized by the
file's content, not its name, and the result names it ("Recognized format: Raindrop.io").
Already saved addresses are skipped unless you untick the option; the same address several
times in one file becomes one bookmark in several collections.

| Tool                                       | How to export                                                    | What is kept                                                                           |
| ------------------------------------------ | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Browsers, Bookmark Ninja and most services | "Export bookmarks" as HTML (Netscape format)                     | folders → collections, tags, descriptions, dates, favicons                             |
| **Raindrop.io**                            | Settings → Backups/Export → **CSV** (HTML works too)             | collections (nested), tags, note, excerpt, date, favorites → pinned, highlights → note |
| **Pocket**                                 | the export **ZIP** (CSV inside) or the classic `ril_export.html` | tags, date, archived → read                                                            |
| **Pinboard**                               | Settings → Backup → **JSON** (HTML works too)                    | title, description, tags, date                                                         |
| **Instapaper**                             | Settings → Export → **CSV**                                      | folders → collections, Archive → read, Starred → pinned, tags, highlighted selection   |
| **Linkwarden**                             | Settings → Migrate data → **export JSON** (HTML works too)       | collections (nested, also empty ones), tags, description, date, pinned                 |
| **Karakeep** (Hoarder)                     | Settings → Import/Export → **export JSON**                       | links with title, tags, note, date; archived → read, favourited → pinned               |
| **Omnivore**                               | the export **ZIP** (or a single `metadata_*.json`)               | labels → tags, description, date, read state, highlights → note                        |
| **Hort**                                   | Settings → Export → JSON                                         | everything (see [export format](export-format.md))                                     |
| **Hort CSV**, spreadsheets                 | Settings → Export → **CSV**, or any CSV with a `url` column      | title, description, note, tags, collections (`A / B; C`), read state, pinned, date     |

Notes:

- Highlights from Raindrop and Omnivore are added to the bookmark's note as Markdown quotes
  (under "Highlights"): Hort anchors highlights in its own archived copy, which does not exist
  yet at import time.
- Entries without a web address (Karakeep text notes and uploads, bookmarklets) are skipped and
  counted in the result.
- Pages are not archived or fetched again during the import: favicons and previews follow in
  the background, archiving afterwards (if enabled).
- ZIP archives are limited to 200 MB unpacked and 20,000 files; the upload itself to 50 MB.
