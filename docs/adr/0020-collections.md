# 0020 – Managing collections

- Status: accepted
- Date: 2026-11-25

## Decision

- **API**: `POST/PATCH/DELETE /collections`. `PATCH parentId` moves a collection with everything
  below it; moving into itself or a descendant is rejected. New and moved collections go to the
  end of their parent. Deleting removes the collection and its sub-collections (cascade) but never
  bookmarks. `GET /collections` returns a depth-first list with full paths and colors.
- **Bookmarks** take `collectionIds` (create, or replace on `PATCH`); every id must belong to the
  user. Responses carry `collections: {id, path}[]` next to `collectionPaths`.
- **Filter**: `GET /bookmarks?collectionId=` includes sub-collections – a collection shows
  everything below it, and the tree shows the same totals. Search keeps `in:`.
- **UI**: a collection tree beside the library (expand/collapse buttons, links in the URL as
  `?collection=`, combinable with the library/catalog/trash views), a dialog for name, place
  and color with delete confirmation, and a collection picker in the bookmark form. The picker
  and the tag input share one accessible chip combobox.

## Not yet

- Manual ordering of collections and drag & drop of bookmarks into collections (phase 2 bulk
  actions); smart collections (saved searches) come later.
