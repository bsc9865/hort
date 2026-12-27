# Hort export format (JSON, version 1)

Hort's complete export – your backup and your way to move to another instance or tool.
Download it in **Settings → Export → JSON** or via `GET /api/export?format=json`. Restore it
in **Settings → Import** (or `POST /api/imports`) on any Hort instance.

The authoritative definition is the Zod schema `exportV1Schema` in
[`packages/shared/src/export.ts`](../packages/shared/src/export.ts).

## Compatibility promise

- Every future Hort version can import version 1 files.
- New versions may **add** fields; readers must ignore fields they do not know.
- Breaking changes get a new `version` number; Hort will keep reading all older versions.

## Structure

```jsonc
{
  "format": "hort-export", // always this value
  "version": 1,
  "exportedAt": "2026-11-25T10:00:00.000Z",
  "app": { "name": "Hort", "version": "0.0.0" },
  "account": { "locale": "de", "settings": {} },
  "tags": [/* Tag */],
  "collections": [/* Collection */],
  "bookmarks": [/* Bookmark */],
  "dashboard": { "tabs": [/* Tab */] },
}
```

Ids (`id`, `parentId`, `tagId`, `collectionId`, `bookmarkId`) are **references within the
file**. Importers assign new ids. All timestamps are ISO 8601 in UTC.

| Object         | Fields                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tag**        | `id`, `parentId` (hierarchy, `null` at the top), `name`, `color`, `createdAt`                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Collection** | `id`, `parentId`, `name`, `icon`, `color`, `sortOrder`, `isSmart`, `smartQuery`, `createdAt`, `updatedAt`                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Bookmark**   | `id`, `url`, `title`, `description`, `note` (Markdown), `type` (`link`, `note`, `image`, `file`, `pdf`), `status` (`active`, `catalog`, `trashed`), `readState` (`unread`, `reading`, `read`), `pinned`, `source`, `openCount`, `lastOpenedAt`, `trashedAt`, optional `remindAt` and `watched`, `createdAt`, `updatedAt`, `tags` (`tagId`, `origin`: `user`/`ai`/`rule`, `confirmed`), `collections` (`collectionId`, `sortOrder`), optional `archive` (`archivedAt`, `finalUrl`, `title`, `snapshots`: `kind`, `mimeType`, `size`, `contentHash`) |
| **Highlight**  | `bookmarkId`, `text`, `prefix`, `suffix` (context before/after), `position` (offset in the article text), `color` (`yellow`, `green`, `blue`, `pink`, `purple`), `note` (Markdown), `createdAt`, `updatedAt`, optional `review` (`dueAt`, `intervalDays`, `ease`, `reps`) – top-level `highlights` array, optional                                                                                                                                                                                                                                 |
| **Rule**       | `name`, `query` (search language), `onSave`, `onSchedule`, `enabled`, `actions` (as in the API; `collectionId`/`groupId` refer to collections and cockpit groups in the file), `createdAt` – top-level `rules` array, optional (ADR 0045)                                                                                                                                                                                                                                                                                                          |
| **Tab**        | `id`, `name`, `color`, `columns` (1–6), `sortOrder`, `groups`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Group**      | `id`, `name`, `color`, `column`, `sortOrder`, `sortMode` (`manual`, `alpha`), `items`                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Item**       | `bookmarkId`, `color`, `sortOrder`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

Colors in the cockpit are one of `slate`, `red`, `orange`, `amber`, `green`, `teal`, `blue`,
`indigo`, `purple`, `pink` or `null`.

## Not included

- Password hash, sessions, API tokens, background jobs, instance settings.
- Favicons and preview images: they are fetched again after a restore.
- Archive files (archived pages, reader views, screenshots, PDFs): they live in the data
  directory (`archive/`), back it up with the volume. The optional `archive` field lists which
  snapshots existed; importers ignore it.

## Restoring

- Tags are matched case-insensitively by name, collections by name under the same parent –
  importing into an account that already has them does not duplicate them.
- Bookmarks whose URL is already saved are skipped by default (normalized comparison); cockpit
  links then point to the existing bookmark. Bookmarks in the trash are restored to the trash.
- Cockpit tabs are appended after existing tabs; with `skipDuplicates`, a tab equal to one that is
  already there (same name, groups and links) is left out, so importing a backup twice does not
  double the cockpit. Account settings are not changed.

## Other formats

| Format        | Contains                                                                                                                                                          | Notes                                                                                                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Netscape HTML | folders, URL, title, `ADD_DATE`/`LAST_MODIFIED` (seconds), `<DD>` description, `TAGS`, `NOTES`                                                                    | Folders = collections (default) or cockpit tabs → groups (`structure=cockpit`); bookmarks in several collections appear in each folder; commas in tag names become spaces |
| CSV           | one row per bookmark: `url,title,description,note,tags,collections,status,read_state,pinned,source,created_at,updated_at`                                         | RFC 4180, UTF-8 with BOM, CRLF; cells that start with `= + - @` are prefixed with `'` (CSV injection)                                                                     |
| Markdown      | one section per collection path, links with description, tags and quoted note                                                                                     | Labels in the account language                                                                                                                                            |
| Obsidian      | ZIP: one `.md` per bookmark with YAML front matter (`title`, `url`, `tags`, `collections`, `created`, `status`, `read`, `hort-id`), description, note, highlights | Folder = first collection path; unsafe file name characters become spaces, equal names get ` (2)`; tags use `-` for spaces                                                |

The trash is only part of the JSON export.
