import {
  and,
  auditLog,
  bookmarks,
  bookmarkTags,
  eq,
  inArray,
  ne,
  sql,
  tags,
  type Db,
  type DbExecutor,
  type TagRow,
} from '@hort/db';
import {
  TAG_AUDIT_ACTIONS,
  TAG_DEPTH_MAX,
  tagAuditSnapshotSchema,
  tagColorSchema,
  tagKey,
  UNDO_RETENTION_DAYS,
  createTagRequestSchema,
  type MergeTagsRequest,
  type Tag,
  type TagAuditAction,
  type TagAuditSnapshot,
  type TagOperationResponse,
  type UpdateTagRequest,
} from '@hort/shared';
import type { z } from 'zod';
import { AppError } from '../errors.js';
import { newId } from '../sync/client-id.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Stays well below SQLite's bound-parameter limit. */
const CHUNK = 500;

function chunks<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) out.push(items.slice(i, i + CHUNK));
  return out;
}

/** Colors outside the palette (older imports) are shown as none. */
function apiColor(color: string | null): Tag['color'] {
  const parsed = tagColorSchema.safeParse(color);
  return parsed.success ? parsed.data : null;
}

export function toApiTag(row: Pick<TagRow, 'id' | 'name' | 'parentId' | 'color'>, count: number) {
  return { id: row.id, name: row.name, parentId: row.parentId, color: apiColor(row.color), count };
}

function ownTags(db: DbExecutor, userId: string): TagRow[] {
  return db.select().from(tags).where(eq(tags.userId, userId)).all();
}

function countFor(db: DbExecutor, tagId: string): number {
  return (
    db
      .select({ count: sql<number>`count(*)` })
      .from(bookmarkTags)
      .innerJoin(bookmarks, eq(bookmarks.id, bookmarkTags.bookmarkId))
      .where(and(eq(bookmarkTags.tagId, tagId), ne(bookmarks.status, 'trashed')))
      .get()?.count ?? 0
  );
}

function assertNameFree(rows: TagRow[], name: string, exceptId?: string) {
  const key = tagKey(name);
  const clash = rows.find((row) => row.id !== exceptId && tagKey(row.name) === key);
  if (clash) {
    throw new AppError('CONFLICT', `A tag named "${clash.name}" already exists`, [
      { path: ['name'], code: 'tag_exists' },
    ]);
  }
}

/** Ancestors of a tag, nearest first (bounded, so corrupt data cannot loop). */
function ancestors(byId: Map<string, TagRow>, parentId: string | null): string[] {
  const out: string[] = [];
  let current = parentId;
  while (current && out.length <= TAG_DEPTH_MAX * 10 && !out.includes(current)) {
    out.push(current);
    current = byId.get(current)?.parentId ?? null;
  }
  return out;
}

/** Levels below a tag (0 for a leaf). */
function height(rows: TagRow[], id: string, seen = new Set<string>()): number {
  if (seen.has(id)) return 0;
  seen.add(id);
  let max = 0;
  for (const row of rows) {
    if (row.parentId === id) max = Math.max(max, 1 + height(rows, row.id, seen));
  }
  return max;
}

/** The parent must be one of the user's tags, not the tag itself or below it, and not too deep. */
function assertParent(rows: TagRow[], id: string | null, parentId: string | null) {
  if (parentId === null) return;
  const byId = new Map(rows.map((row) => [row.id, row]));
  if (!byId.has(parentId)) throw new AppError('NOT_FOUND', 'Parent tag not found');
  const chain = [parentId, ...ancestors(byId, byId.get(parentId)?.parentId ?? null)];
  if (id !== null && chain.includes(id)) {
    throw new AppError('VALIDATION_FAILED', 'A tag cannot be placed inside itself', [
      { path: ['parentId'], code: 'tag_cycle' },
    ]);
  }
  const depth = chain.length + 1 + (id === null ? 0 : height(rows, id));
  if (depth > TAG_DEPTH_MAX) {
    throw new AppError(
      'VALIDATION_FAILED',
      `Tags nest at most ${String(TAG_DEPTH_MAX)} levels deep`,
      [{ path: ['parentId'], code: 'tag_too_deep' }],
    );
  }
}

export function createTag(
  db: Db,
  userId: string,
  input: z.output<typeof createTagRequestSchema>,
): Tag {
  return db.transaction((tx) => {
    const rows = ownTags(tx, userId);
    assertNameFree(rows, input.name);
    assertParent(rows, null, input.parentId);
    const row = tx
      .insert(tags)
      .values({
        id: newId(tx, tags, input.id),
        userId,
        name: input.name,
        parentId: input.parentId,
        color: input.color,
      })
      .returning()
      .get();
    return toApiTag(row, 0);
  });
}

export function updateTag(
  db: Db,
  userId: string,
  id: string,
  changes: UpdateTagRequest,
  now = new Date(),
): Tag {
  return db.transaction((tx) => {
    const rows = ownTags(tx, userId);
    const row = rows.find((candidate) => candidate.id === id);
    if (!row) throw new AppError('NOT_FOUND', 'Tag not found');
    if (changes.name !== undefined) assertNameFree(rows, changes.name, id);
    if (changes.parentId !== undefined) assertParent(rows, id, changes.parentId);
    // The search index follows a rename through a trigger (migration 0013).
    const updated = tx
      .update(tags)
      .set({
        ...(changes.name !== undefined ? { name: changes.name } : {}),
        ...(changes.parentId !== undefined ? { parentId: changes.parentId } : {}),
        ...(changes.color !== undefined ? { color: changes.color } : {}),
        updatedAt: now,
      })
      .where(eq(tags.id, id))
      .returning()
      .get();
    return toApiTag(updated, countFor(tx, id));
  });
}

/** Parents before children, so restored tags can point at their restored parents. */
function parentsFirst(rows: TagRow[]): TagRow[] {
  const ids = new Set(rows.map((row) => row.id));
  const out: TagRow[] = [];
  const done = new Set<string>();
  const visit = (row: TagRow, depth: number) => {
    if (done.has(row.id)) return;
    done.add(row.id);
    const parent =
      row.parentId && ids.has(row.parentId) ? rows.find((r) => r.id === row.parentId) : undefined;
    if (parent && depth < 100) visit(parent, depth + 1);
    out.push(row);
  };
  for (const row of rows) visit(row, 0);
  return out;
}

function linksOf(db: DbExecutor, tagIds: string[]) {
  return chunks(tagIds).flatMap((part) =>
    db.select().from(bookmarkTags).where(inArray(bookmarkTags.tagId, part)).all(),
  );
}

function touchBookmarks(db: DbExecutor, ids: Iterable<string>, now: Date) {
  for (const part of chunks([...new Set(ids)])) {
    db.update(bookmarks).set({ updatedAt: now }).where(inArray(bookmarks.id, part)).run();
  }
}

/** Removes tags and their links, recording everything needed to undo it. */
function removeTags(
  db: DbExecutor,
  userId: string,
  action: TagAuditAction,
  params: unknown,
  removed: TagRow[],
  added: { bookmarkId: string; tagId: string }[],
  moved: { id: string; parentId: string | null }[],
  now: Date,
): TagOperationResponse {
  const ids = removed.map((row) => row.id);
  const links = linksOf(db, ids);
  const snapshot: TagAuditSnapshot = {
    tags: parentsFirst(removed).map((row) => ({
      id: row.id,
      name: row.name,
      parentId: row.parentId,
      color: row.color,
      createdAt: row.createdAt.getTime(),
      updatedAt: row.updatedAt.getTime(),
    })),
    links: links.map((link) => ({
      bookmarkId: link.bookmarkId,
      tagId: link.tagId,
      origin: link.origin,
      confirmed: link.confirmed,
      createdAt: link.createdAt.getTime(),
    })),
    added,
    moved,
  };
  // Delete the links explicitly (not only by cascade), so the search index triggers run.
  for (const part of chunks(ids)) {
    db.delete(bookmarkTags).where(inArray(bookmarkTags.tagId, part)).run();
  }
  for (const part of chunks(ids)) db.delete(tags).where(inArray(tags.id, part)).run();
  const affected = new Set([
    ...links.map((link) => link.bookmarkId),
    ...added.map((link) => link.bookmarkId),
  ]);
  touchBookmarks(db, affected, now);
  const entry = db
    .insert(auditLog)
    .values({
      userId,
      action,
      params: JSON.stringify(params),
      snapshot: JSON.stringify(snapshot),
      affected: affected.size,
      createdAt: now,
    })
    .returning({ id: auditLog.id })
    .get();
  return { tags: removed.length, bookmarks: affected.size, operationId: entry.id };
}

/**
 * Merges tags into a target: their bookmarks get the target tag, their child tags move under
 * the target, then they are deleted. One transaction, undoable (ADR 0036).
 */
export function mergeTags(
  db: Db,
  userId: string,
  { sourceIds, targetId }: MergeTagsRequest,
  now = new Date(),
): TagOperationResponse {
  return db.transaction((tx) => {
    const rows = ownTags(tx, userId);
    const byId = new Map(rows.map((row) => [row.id, row]));
    const target = byId.get(targetId);
    if (!target) throw new AppError('NOT_FOUND', 'Target tag not found');
    const sourceSet = new Set(sourceIds.filter((id) => id !== targetId));
    const sources = [...sourceSet].map((id) => byId.get(id));
    if (sources.some((row) => row === undefined)) throw new AppError('NOT_FOUND', 'Tag not found');
    if (sourceSet.size === 0) {
      throw new AppError('VALIDATION_FAILED', 'Choose at least one tag other than the target', [
        { path: ['sourceIds'], code: 'too_small' },
      ]);
    }
    /** Nearest ancestor of a tag that is not being merged away. */
    const keptAncestor = (parentId: string | null) =>
      ancestors(byId, parentId).find((id) => !sourceSet.has(id)) ?? null;

    const moved: { id: string; parentId: string | null }[] = [];
    const move = (row: TagRow, parentId: string | null) => {
      if (row.parentId === parentId) return;
      moved.push({ id: row.id, parentId: row.parentId });
      tx.update(tags).set({ parentId, updatedAt: now }).where(eq(tags.id, row.id)).run();
      row.parentId = parentId;
    };
    // A target below a merged tag is lifted out of it first.
    if (target.parentId && sourceSet.has(target.parentId))
      move(target, keptAncestor(target.parentId));
    const targetAncestors = new Set(ancestors(byId, target.parentId));
    for (const row of rows) {
      if (row.id === targetId || sourceSet.has(row.id)) continue;
      if (!row.parentId || !sourceSet.has(row.parentId)) continue;
      // Children move under the target – unless the target is below them (that would loop).
      move(row, targetAncestors.has(row.id) ? keptAncestor(row.parentId) : targetId);
    }

    // Bookmarks of the merged tags get the target tag (a confirmed link wins over a suggestion).
    const has = new Set(linksOf(tx, [targetId]).map((link) => link.bookmarkId));
    const newLinks = new Map<string, typeof bookmarkTags.$inferSelect>();
    for (const link of linksOf(tx, [...sourceSet])) {
      if (has.has(link.bookmarkId)) continue;
      const known = newLinks.get(link.bookmarkId);
      if (!known || (!known.confirmed && link.confirmed)) newLinks.set(link.bookmarkId, link);
    }
    const values = [...newLinks.values()].map((link) => ({
      bookmarkId: link.bookmarkId,
      tagId: targetId,
      origin: link.origin,
      confirmed: link.confirmed,
      createdAt: now,
    }));
    for (const part of chunks(values)) tx.insert(bookmarkTags).values(part).run();
    tx.update(tags).set({ updatedAt: now }).where(eq(tags.id, targetId)).run();

    return removeTags(
      tx,
      userId,
      'mergeTags',
      { sourceIds: [...sourceSet], targetId },
      sources.filter((row): row is TagRow => row !== undefined),
      values.map((link) => ({ bookmarkId: link.bookmarkId, tagId: targetId })),
      moved,
      now,
    );
  });
}

/** Deletes a tag: bookmarks keep everything else, child tags move up one level. Undoable. */
export function deleteTag(db: Db, userId: string, id: string, now = new Date()) {
  return db.transaction((tx) => {
    const rows = ownTags(tx, userId);
    const row = rows.find((candidate) => candidate.id === id);
    if (!row) throw new AppError('NOT_FOUND', 'Tag not found');
    const moved: { id: string; parentId: string | null }[] = [];
    for (const child of rows.filter((candidate) => candidate.parentId === id)) {
      moved.push({ id: child.id, parentId: id });
      tx.update(tags)
        .set({ parentId: row.parentId, updatedAt: now })
        .where(eq(tags.id, child.id))
        .run();
    }
    return removeTags(tx, userId, 'deleteTag', { id }, [row], [], moved, now);
  });
}

/**
 * Undoes a merge or delete: the tags come back with their ids, links and children. Fails with
 * CONFLICT when a tag of the same name was created meanwhile (rename or merge it first).
 */
export function undoTagOperation(db: Db, userId: string, operationId: string, now = new Date()) {
  return db.transaction((tx) => {
    const entry = tx
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.id, operationId), eq(auditLog.userId, userId)))
      .get();
    if (
      !entry ||
      !(TAG_AUDIT_ACTIONS as readonly string[]).includes(entry.action) ||
      now.getTime() - entry.createdAt.getTime() > UNDO_RETENTION_DAYS * DAY_MS
    ) {
      throw new AppError('NOT_FOUND', 'Operation not found');
    }
    if (entry.undoneAt) throw new AppError('CONFLICT', 'Operation was already undone');
    const snapshot = tagAuditSnapshotSchema.parse(JSON.parse(entry.snapshot));

    const rows = ownTags(tx, userId);
    for (const tag of snapshot.tags) assertNameFree(rows, tag.name);
    const live = new Set(rows.map((row) => row.id));
    for (const tag of snapshot.tags) {
      tx.insert(tags)
        .values({
          id: tag.id,
          userId,
          name: tag.name,
          parentId: tag.parentId && live.has(tag.parentId) ? tag.parentId : null,
          color: tag.color,
          createdAt: new Date(tag.createdAt),
          updatedAt: new Date(tag.updatedAt),
        })
        .run();
      live.add(tag.id);
    }

    for (const link of snapshot.added) {
      tx.delete(bookmarkTags)
        .where(
          and(eq(bookmarkTags.bookmarkId, link.bookmarkId), eq(bookmarkTags.tagId, link.tagId)),
        )
        .run();
    }
    const ownBookmarks = new Set(
      chunks([...new Set(snapshot.links.map((link) => link.bookmarkId))]).flatMap((part) =>
        tx
          .select({ id: bookmarks.id })
          .from(bookmarks)
          .where(and(eq(bookmarks.userId, userId), inArray(bookmarks.id, part)))
          .all()
          .map((row) => row.id),
      ),
    );
    const restore = snapshot.links
      .filter((link) => ownBookmarks.has(link.bookmarkId))
      .map((link) => ({ ...link, createdAt: new Date(link.createdAt) }));
    for (const part of chunks(restore)) {
      tx.insert(bookmarkTags).values(part).onConflictDoNothing().run();
    }

    // Parents moved back – unless the tree changed meanwhile so that it would loop.
    const current = ownTags(tx, userId);
    const byId = new Map(current.map((row) => [row.id, row]));
    for (const { id, parentId } of [...snapshot.moved].reverse()) {
      const row = byId.get(id);
      if (!row || (parentId !== null && !byId.has(parentId))) continue;
      if (
        parentId !== null &&
        [parentId, ...ancestors(byId, byId.get(parentId)?.parentId ?? null)].includes(id)
      ) {
        continue;
      }
      tx.update(tags).set({ parentId, updatedAt: now }).where(eq(tags.id, id)).run();
      row.parentId = parentId;
    }

    touchBookmarks(
      tx,
      [...restore.map((link) => link.bookmarkId), ...snapshot.added.map((link) => link.bookmarkId)],
      now,
    );
    tx.update(auditLog).set({ undoneAt: now }).where(eq(auditLog.id, entry.id)).run();
    return { restored: snapshot.tags.length };
  });
}
