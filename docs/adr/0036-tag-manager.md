# 0036 – Tag manager and hierarchical tags

- Status: accepted
- Date: 2026-11-27

## Context

The roadmap asks for hierarchical tags and a tag manager (rename, merge, color). The `tags`
table already had `parent_id` and `color` since the first schema, and the JSON export carries
both, but nothing used them. After imports, tag lists tend to be messy (`js`, `JavaScript`,
`javascript-code`), so merging has to be quick and safe.

## Decision

- **Hierarchy through `parentId`, names stay unique per user** (case-insensitive). Bookmarks,
  the extension, imports and bulk actions keep addressing tags by name; a tag's place in the
  tree is shown as a path ("dev / rust") only in the manager. Two tags "rust" under different
  parents are therefore not possible – accepted, it keeps every existing API unchanged.
- **`tag:dev` includes child tags**, like `in:` includes sub-collections. The tree is limited to
  10 levels and can never loop: moving a tag inside itself or its subtree fails with
  `VALIDATION_FAILED`.
- **Colors from the cockpit palette** (`DASHBOARD_COLORS`), shown as a decorative dot next to
  the name in the manager and on tag chips; the name always carries the meaning (AA contrast).
  Colors outside the palette (old imports) are reported as none and kept in the database.
- **API**: `POST /api/tags`, `PATCH /api/tags/{id}` (name, parent, color), `DELETE
/api/tags/{id}`, `POST /api/tags/merge` (`sourceIds`, `targetId`) and
  `POST /api/tags/operations/{id}/undo`. `GET /api/tags` now returns `parentId` and `color`.
- **Rename to an existing name is a conflict**, not an implicit merge: the UI offers "Merge
  into …" instead, so merging is always a deliberate, explained step.
- **Merge**: bookmarks of the sources get the target tag (a confirmed link wins over an
  unconfirmed suggestion), child tags move under the target, the sources are deleted. If the
  target sits below a source it moves up first; a child that is an ancestor of the target moves
  to the nearest kept ancestor instead (no loops).
- **Delete** removes the tag from its bookmarks (they stay) and moves child tags up one level.
- **Undo for merge and delete** through the audit log (ADR 0027) with two new action types
  `mergeTags` and `deleteTag` (migration 0015 rebuilds `audit_log` for the check constraint).
  The snapshot stores the deleted tags, their links, the links the merge added and the parent
  changes. Undo restores the tags with their ids; it fails with `CONFLICT` when a tag of the
  same name was created meanwhile. The bulk undo endpoint ignores tag operations and vice versa.
  Rename, move and color are not recorded: they are undone by editing again.
- **Search index**: renames are already handled by the `bookmarks_fts_tag_rename` trigger;
  merge and delete remove links explicitly so the link triggers update `bookmarks_fts`.
- **UI**: page "Tags" (library navigation, command palette): tree with filter, counts, links to
  the tag search, edit dialog (name, parent, color), delete with undo, multi-select and merge
  dialog with the most used selected tag as the default target.
- **Extension**: it reads only tag names with a lenient schema, so it keeps working against
  older servers.

## Consequences

- Same-named tags in different branches are not possible; the path display makes the tree
  readable without it.
- The tag list is loaded completely for the manager and the chip colors (one shared query);
  users have hundreds of tags at most, `limit` now allows up to 10,000.
