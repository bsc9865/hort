# REST API

Everything the web app does goes through the REST API. The OpenAPI 3.1 spec is served at
`/api/openapi.json` and committed as [`openapi.json`](openapi.json).

The complete reference of every endpoint – parameters, bodies, responses, curl examples – is
at **`/api-docs`** on your instance, generated from `/api/openapi.json` ([ADR 0040](adr/0040-api-reference-page.md)).

## Authentication

- **Session cookie** – what the web app uses (sign in with `POST /api/auth/login`).
- **API token** – for scripts, the browser extension and integrations. Create one under
  **Settings → API tokens** (or `POST /api/tokens` while signed in) and send it as a header:

```
curl -H "Authorization: Bearer hort_…" https://hort.example.org/api/bookmarks
```

| Scope   | Allows                                                                |
| ------- | --------------------------------------------------------------------- |
| `read`  | `GET` requests (list, search, export, lookup, …)                      |
| `write` | Everything except account and token management (`/auth/*`, `/tokens`) |

`GET /api/auth/me` works with any token, to check which account it belongs to. Tokens are shown
once, stored only as a hash, can expire, and stop working immediately when revoked. See
[ADR 0022](adr/0022-api-tokens.md).

### Two-factor sign-in

With two-factor sign-in on, `POST /api/auth/login` answers **202** with
`{"twoFactorRequired":true,"challenge":"…"}` instead of setting the cookie; finish with
`POST /api/auth/login/2fa` (`{"challenge":"…","code":"123456"}`, a recovery code works too)
within 5 minutes. Setting it up (`/api/auth/2fa`, `/setup`, `/enable`, `/disable`,
`/recovery-codes`) needs a browser session. API tokens are not affected. See
[ADR 0038](adr/0038-two-factor-sign-in.md).

### Administration

`/api/admin/*` (users, invite and reset links, registration, backups) needs an administrator with
a browser session; API tokens are refused. Registering with an invite: `POST /api/auth/register`
with `"invite": "<token>"`. See [ADR 0042](adr/0042-user-administration-and-invites.md).

### Webhooks

`/api/webhooks` manages outgoing webhooks (`bookmark.created`, `bookmark.updated`,
`bookmark.deleted`); deliveries are signed with HMAC-SHA256. See [webhooks.md](webhooks.md).

### Shared collections

`/api/collections/{id}/members` shares a collection with other accounts (roles `viewer`,
`editor`, `admin`); members use `/api/shared` and `/api/shared/{id}/bookmarks`. Bookmarks stay with
the owner. See [ADR 0043](adr/0043-shared-collections.md).

## Examples

```
# Is this URL already saved? (normalized comparison, no page fetch)
curl -H "Authorization: Bearer $TOKEN" \
  "https://hort.example.org/api/bookmarks/lookup?url=https%3A%2F%2Fexample.org%2F"

# Save a bookmark with tags into the catalog
curl -H "Authorization: Bearer $TOKEN" -H "content-type: application/json" \
  -d '{"url":"https://example.org/","tags":["docs"],"status":"catalog","source":"api"}' \
  https://hort.example.org/api/bookmarks
```

## Sync: changes since last time

Clients that keep their own copy (the desktop app, scripts) can ask what changed instead of
loading everything ([ADR 0086](adr/0086-sync.md)):

```sh
curl -H "Authorization: Bearer $TOKEN" "https://hort.example.org/api/sync/changes?since=0"
```

The answer lists bookmarks, tags, collections and cockpit tabs, groups and links that changed,
each once with its current state (`data` is `null` for deleted ones), plus a `cursor`. Next time
pass that cursor as `since`; while `hasMore` is true, ask again right away. A client that loaded
everything the regular way can start from `GET /api/sync/cursor` (the current end of the feed). A changed tag,
collection, tab or group also brings the bookmarks that show its name. Deletions are remembered
for 90 days: a client further behind gets `410 SYNC_RESYNC_REQUIRED` and starts again from 0.

For changes made offline:

- **Own ids**: `POST /api/bookmarks`, `/notes`, `/tags`, `/collections`, `/dashboard/tabs`,
  `/dashboard/groups` and `/dashboard/items` accept an `id` (a UUID) chosen by the client, so it
  can refer to the new thing before the server has seen it. A taken id gives `409 ID_TAKEN`.
- **Idempotency-Key**: send a unique key (8–200 characters) with a changing request. If the
  connection breaks and the client sends the same request with the same key again, it gets the
  first answer (header `Idempotent-Replayed: true`) instead of a second change. Keys are kept for
  a day; using one for a different request gives `422 IDEMPOTENCY_KEY_REUSED`.

## Saving many at once

`POST /api/bookmarks/batch` saves up to 100 addresses in one transaction with shared `tags`,
`collectionIds` and optionally a `newCollectionName`; already saved and repeated addresses are
skipped (`skipDuplicates`, default true). `POST /api/bookmarks/lookup` (`{"urls":[…]}`) tells which
of up to 100 URLs are already saved. See [ADR 0031](adr/0031-save-all-tabs-and-new-tab-page.md).

## Bulk changes

`POST /api/bookmarks/bulk` applies one action to up to 1000 bookmarks in a single transaction,
e.g. `{"ids":["…","…"],"action":{"type":"addTags","tags":["docs"]}}`. Actions: `addTags`,
`removeTags`, `setTags`, `move` (`collectionId` or `null`), `addToCollection`, `setStatus`
(`active`/`catalog`), `trash`, `deleteForever` (trashed bookmarks only). The response
`{"affected":2,"operationId":"…"}` carries an undo handle: `POST /api/bookmarks/bulk/{operationId}/undo`
restores the previous state (once, within 30 days). See
[ADR 0027](adr/0027-bulk-actions-and-undo.md).

## Tags

`GET /api/tags?limit=…` lists tags with `parentId`, `color` and usage `count` (`q` suggests by
name). `POST /api/tags` creates one (`name`, optional `parentId`, `color` from the cockpit
palette), `PATCH /api/tags/{id}` renames, moves or colors it (an existing name fails with
`CONFLICT`). `POST /api/tags/merge` (`{"sourceIds":["…"],"targetId":"…"}`) and
`DELETE /api/tags/{id}` return `{"tags":1,"bookmarks":3,"operationId":"…"}`; undo with
`POST /api/tags/operations/{operationId}/undo` within 30 days. `tag:name` in searches includes
child tags. See [ADR 0036](adr/0036-tag-manager.md).

## Archive

Bookmarks carry `archive` (`state`: `pending`, `done`, `failed`, `skipped`; `reason`,
`archivedAt`, `size`). `POST /api/bookmarks/{id}/archive` captures a page again,
`GET /api/bookmarks/{id}/snapshots` lists the files (`html`, `readable`, `screenshot`, `pdf`),
`GET /api/snapshots/{id}/content` serves one (HTML in a sandbox: no scripts, nothing external),
`POST /api/archive/run` archives everything not yet archived, `GET /api/archive/summary` returns
counts and bytes. See [ADR 0032](adr/0032-page-archive.md).

## Reader view

`GET /api/bookmarks/{id}/reader` returns the archived article (sanitized HTML), reading time,
saved position and read state; `PUT /api/bookmarks/{id}/progress` (`{"progress":0.4}`) stores the
position. Typography lives in the settings (`readerFont`, `readerFontSize`, `readerWidth`,
`readerTheme`). See [ADR 0033](adr/0033-reader-view.md).

## Highlights

`POST /api/bookmarks/{id}/highlights` (`{"text":"…","prefix":"…","suffix":"…","position":120,"color":"green"}`)
highlights text of the reader view; `GET` on the same path lists them, `PATCH`/`DELETE
/api/highlights/{id}` change or remove one, `GET /api/highlights?q=…&color=…` lists all. See
[ADR 0035](adr/0035-highlights.md).

## Link checks

Every bookmark carries `linkCheck` (`state`: `ok`, `redirect`, `broken`, `failing`, `blocked`;
`httpStatus`, `finalUrl`, `checkedAt`) or `null` until checked. `POST /api/bookmarks/{id}/check`
checks one link now, `POST /api/link-checks/run` schedules all, `GET /api/link-checks/summary`
returns counts. Search with `is:broken` / `is:redirect`. See
[ADR 0029](adr/0029-dead-link-checker.md).

## Duplicates

`GET /api/bookmarks/duplicates` returns groups of bookmarks with the same normalized address and
a `suggestedKeepId` each. `POST /api/bookmarks/merge` (`{"keepId":"…","mergeIds":["…"]}`) merges
tags, collections, notes and cockpit places into the kept bookmark and moves the others to the
trash. See [ADR 0028](adr/0028-duplicate-finder-and-merge.md).

## Public share links

`POST /api/shares` creates a read-only link to a collection or cockpit tab
(`{"kind":"collection","targetId":"…","password":"…","expiresInDays":30}`); visitors open
`/s/{token}`. Notes and tags are only shown with `"includeNotesAndTags": true`. Visitors' API:
`GET /api/public/shares/{token}` (401 `PASSWORD_REQUIRED` when protected) and
`POST /api/public/shares/{token}/unlock` (`{"password":"…"}` → a 12-hour `access` grant). See
[ADR 0025](adr/0025-public-share-links.md).
