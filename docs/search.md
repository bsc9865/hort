# Search

Type into the search field in the header (shortcut: <kbd>/</kbd>). Results appear in the
library as you type, ranked by relevance, with matches highlighted. The search is part of the
URL (`/library?q=…`), so you can bookmark it and use back/forward. The same syntax works in the
API: `GET /api/bookmarks?q=…`.

## Syntax

| Input                                      | Finds                                                                                                                          |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `rust cli`                                 | bookmarks containing **all** words; the start of a word is enough (`typ` finds _TypeScript_)                                   |
| `"ham radio"`                              | this exact phrase                                                                                                              |
| `funk -kurzwelle`                          | _funk_ but not _kurzwelle_ (`-"two words"` excludes a phrase)                                                                  |
| `tag:dev` · `tag:"mail client"`            | bookmarks with this tag or one of its child tags (case-insensitive)                                                            |
| `site:github.com`                          | bookmarks from this site, including subdomains (`gist.github.com`)                                                             |
| `url:github.com/*/issues`                  | addresses containing this text; `*` stands for anything (case-insensitive)                                                     |
| `in:Funk` · `in:"Work / Tools"`            | bookmarks in this collection or its sub-collections (name or path)                                                             |
| `is:unread` · `is:reading` · `is:read`     | by read state                                                                                                                  |
| `is:pinned` · `is:catalog`                 | pinned bookmarks / bookmarks in the catalog                                                                                    |
| `is:trashed`                               | bookmarks in the trash (otherwise the trash is never searched)                                                                 |
| `is:broken` · `is:redirect`                | dead links / links that redirect elsewhere (from the link checker)                                                             |
| `is:archived`                              | bookmarks with an archived copy of the page                                                                                    |
| `archive:only` · `archive:no`              | search words only in archived page text / everywhere except there                                                              |
| `color:blue` · `farbe:blau`                | images by their main color: red, orange, yellow, green, teal, blue, purple, pink, brown, black, white, gray (German names too) |
| `type:note` (link, note, image, file, pdf) | by bookmark type                                                                                                               |
| `after:2024-01-01` · `before:2025-01-01`   | by the date the bookmark was saved (UTC)                                                                                       |
| `after:7d` · `before:30d` (d, w, m, y)     | saved within / before the last 7 days, 30 days (also weeks, months, years)                                                     |
| `source:extension` (web, import, email …)  | by how the bookmark was saved (web, extension, import, email, api, share)                                                      |
| `opened:30d` · `-opened:6m`                | opened within the last 30 days / not opened for six months (or never)                                                          |
| `opens:5` · `is:unopened`                  | opened at least five times / never opened                                                                                      |
| `is:reminder` · `is:due`                   | bookmarks with a reminder / whose reminder date has come                                                                       |

Every operator can be negated (`-tag:contest`, `-site:youtube.com`, `-in:Archive`) and all
parts combine freely: `site:youtube.com tag:funk -contest after:2025-06-01`.

Searched fields, in order of weight: title, tags, URL, description, note, and the text of the
archived page (first 200,000 characters). Results that match only in the archived text show an
excerpt around the match.

## Search modes

`GET /api/bookmarks?q=…&mode=…` (and the buttons above the results) choose where the words are
looked for: `all` (default), `text` (title, tags, address, description, note – like
`archive:no`), `content` (archived page and file text only – like `archive:only`) or `meaning`
(semantic search only, ADR 0047; empty without it). Each answer lists `matchKinds` – `text`,
`content` or `meaning` per result – and `tookMs`, the time the server needed
([ADR 0089](adr/0089-search-modes.md)).

## Details

- Accents and umlauts are folded: `cafe` finds _Café_, `uber` finds _über_. **Exception:** `ß`
  is not turned into `ss` (`strasse` does not find _Straße_; type `straße`).
- There is no language-specific stemming; prefix matching covers most word forms
  (`funkger` finds _Funkgerät_ and _Funkgeräte_).
- Words of three or more letters also match **inside words** of the title, description,
  address and tag names (`funk` finds _Amateurfunk_; ADR 0091) – only when every term is such a
  word (no phrases, no exclusions, not `archive:only`). These hits come after the full-text
  hits, newest first; the comparison ignores case for ASCII letters only. Semantic search is planned for phase 3.
- Anything the parser does not understand (unknown operators, invalid dates) is searched as
  plain text – a query never fails. Familiar names for an operator (`collection:`, `folder:`,
  `sammlung:` → `in:`; `tags:`, `label:` → `tag:`; `domain:`, `host:` → `site:`; `status:` →
  `is:`; `since:` → `after:`; `until:` → `before:` …) get a hint above the results with the
  right one.
- Archived page text is indexed when a page is archived and replaced when it is archived again
  (see [ADR 0034](adr/0034-search-in-archived-content.md)).

## Smart lists

A search you use often can be kept as a **smart list**: search, then choose
**Save as smart list**. It appears in the collection sidebar (marked with ⌕) and always shows
the current matches – new bookmarks that match show up by themselves. **Edit smart list**
changes the name, the place in the tree or the search.

Smart lists hold no bookmarks of their own, so they are not offered when you choose a collection
for a bookmark, and they cannot be shared. In the API, a smart list is a collection with
`smartQuery` (`POST /api/collections`), and `GET /api/bookmarks?collectionId=…` returns its
matches. See [ADR 0044](adr/0044-smart-lists.md).

## Search by meaning

When an administrator has set up AI (optional, see [ai.md](ai.md)), searches with words also find
bookmarks by meaning – marked "by meaning" – and every bookmark offers **Similar**. Filters apply
as usual.
