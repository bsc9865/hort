import {
  and,
  archives,
  asc,
  auditLog,
  bookmarkCollections,
  bookmarks,
  bookmarkTags,
  collections,
  dashboardGroups,
  dashboardItems,
  eq,
  inArray,
  rules,
  sql,
  tags,
  type Db,
  type DbExecutor,
  type RuleRow,
} from '@hort/db';
import { parseQuery } from '@hort/search';
import {
  RULE_AUDIT_ACTION,
  ruleActionSchema,
  tagKey,
  type AuditSnapshot,
  type Rule,
  type RuleAction,
} from '@hort/shared';
import { z } from 'zod';
import { enqueueArchive } from '../archive/service.js';
import {
  appendToCollection,
  chunks,
  snapshotCollections,
  snapshotTags,
} from '../bookmarks/bulk.js';
import { resolveTagIds } from '../bookmarks/tags.js';
import { nextSortOrder } from '../dashboard/service.js';
import { AppError } from '../errors.js';
import { matchingBookmarkIds } from '../search/execute.js';

const actionsSchema = z.array(ruleActionSchema);

/** Stored actions; anything unreadable (a future or corrupt entry) is dropped. */
export function ruleActions(row: RuleRow): RuleAction[] {
  const parsed = actionsSchema.safeParse(row.actions);
  return parsed.success ? parsed.data : [];
}

export function toApiRule(row: RuleRow): Rule {
  return {
    id: row.id,
    name: row.name,
    query: row.query,
    onSave: row.onSave,
    onSchedule: row.onSchedule,
    enabled: row.enabled,
    actions: ruleActions(row),
    lastRunAt: row.lastRunAt?.toISOString() ?? null,
    lastAffected: row.lastAffected,
    createdAt: row.createdAt.toISOString(),
  };
}

export function listRules(db: DbExecutor, userId: string): RuleRow[] {
  return db
    .select()
    .from(rules)
    .where(eq(rules.userId, userId))
    .orderBy(asc(rules.createdAt), asc(rules.id))
    .all();
}

export function ownRule(db: DbExecutor, userId: string, id: string): RuleRow {
  const row = db
    .select()
    .from(rules)
    .where(and(eq(rules.id, id), eq(rules.userId, userId)))
    .get();
  if (!row) throw new AppError('NOT_FOUND', 'Rule not found');
  return row;
}

/** Collections must be the user's own normal collections, groups the user's cockpit groups. */
export function assertActionTargets(db: DbExecutor, userId: string, actions: RuleAction[]): void {
  actions.forEach((action, index) => {
    if (action.type === 'addToCollection' || action.type === 'moveToCollection') {
      const row = db
        .select({ isSmart: collections.isSmart })
        .from(collections)
        .where(and(eq(collections.id, action.collectionId), eq(collections.userId, userId)))
        .get();
      if (!row || row.isSmart) {
        throw new AppError('VALIDATION_FAILED', 'Unknown collection', [
          { path: ['actions', index, 'collectionId'], code: 'not_found' },
        ]);
      }
    }
    if (action.type === 'addToGroup' && !groupExists(db, userId, action.groupId)) {
      throw new AppError('VALIDATION_FAILED', 'Unknown cockpit group', [
        { path: ['actions', index, 'groupId'], code: 'not_found' },
      ]);
    }
  });
}

function groupExists(db: DbExecutor, userId: string, groupId: string): boolean {
  return (
    db
      .select({ id: dashboardGroups.id })
      .from(dashboardGroups)
      .where(and(eq(dashboardGroups.id, groupId), eq(dashboardGroups.userId, userId)))
      .get() !== undefined
  );
}

function collectionUsable(db: DbExecutor, userId: string, collectionId: string): boolean {
  const row = db
    .select({ isSmart: collections.isSmart })
    .from(collections)
    .where(and(eq(collections.id, collectionId), eq(collections.userId, userId)))
    .get();
  return row !== undefined && !row.isSmart;
}

interface State {
  status: 'active' | 'catalog' | 'trashed';
  /** Only web links go into the cockpit or the archive (ADR 0060). */
  isLink: boolean;
  trashedAt: Date | null;
  readState: 'unread' | 'reading' | 'read';
  pinned: boolean;
  /** Lower-cased tag keys. */
  tagKeys: Set<string>;
  collectionIds: Set<string>;
  groupIds: Set<string>;
  hasArchive: boolean;
}

function loadState(db: DbExecutor, ids: string[]): Map<string, State> {
  const state = new Map<string, State>();
  for (const part of chunks(ids)) {
    for (const row of db
      .select({
        id: bookmarks.id,
        status: bookmarks.status,
        type: bookmarks.type,
        trashedAt: bookmarks.trashedAt,
        readState: bookmarks.readState,
        pinned: bookmarks.pinned,
      })
      .from(bookmarks)
      .where(inArray(bookmarks.id, part))
      .all()) {
      const { type, ...rest } = row;
      state.set(row.id, {
        ...rest,
        isLink: type === 'link',
        tagKeys: new Set(),
        collectionIds: new Set(),
        groupIds: new Set(),
        hasArchive: false,
      });
    }
    for (const row of db
      .select({ bookmarkId: bookmarkTags.bookmarkId, name: tags.name })
      .from(bookmarkTags)
      .innerJoin(tags, eq(tags.id, bookmarkTags.tagId))
      .where(inArray(bookmarkTags.bookmarkId, part))
      .all()) {
      state.get(row.bookmarkId)?.tagKeys.add(tagKey(row.name));
    }
    for (const row of db
      .select({ bookmarkId: bookmarkCollections.bookmarkId, id: bookmarkCollections.collectionId })
      .from(bookmarkCollections)
      .where(inArray(bookmarkCollections.bookmarkId, part))
      .all()) {
      state.get(row.bookmarkId)?.collectionIds.add(row.id);
    }
    for (const row of db
      .select({ bookmarkId: dashboardItems.bookmarkId, groupId: dashboardItems.groupId })
      .from(dashboardItems)
      .where(inArray(dashboardItems.bookmarkId, part))
      .all()) {
      state.get(row.bookmarkId)?.groupIds.add(row.groupId);
    }
    for (const row of db
      .select({ bookmarkId: archives.bookmarkId })
      .from(archives)
      .where(inArray(archives.bookmarkId, part))
      .all()) {
      const entry = state.get(row.bookmarkId);
      if (entry) entry.hasArchive = true;
    }
  }
  return state;
}

/** Whether the action would change this bookmark (rules only touch what needs to change). */
function changes(action: RuleAction, s: State, archiveAvailable: boolean): boolean {
  switch (action.type) {
    case 'addTags':
      return action.tags.some((name) => !s.tagKeys.has(tagKey(name)));
    case 'removeTags':
      return action.tags.some((name) => s.tagKeys.has(tagKey(name)));
    case 'addToCollection':
      return !s.collectionIds.has(action.collectionId);
    case 'moveToCollection':
      return s.collectionIds.size !== 1 || !s.collectionIds.has(action.collectionId);
    case 'addToGroup':
      return s.isLink && !s.groupIds.has(action.groupId);
    case 'archive':
      return archiveAvailable && s.isLink && !s.hasArchive;
    case 'moveToCatalog':
      return s.status === 'active';
    case 'markRead':
      return s.readState !== 'read';
    case 'pin':
      return !s.pinned;
  }
}

export interface RunOptions {
  archiveAvailable: boolean;
  /** Record the run in the audit log so it can be undone (manual and scheduled runs). */
  record: boolean;
  now?: Date;
}

export interface RunResult {
  affected: number;
  operationId: string | null;
  affectedIds: string[];
  archiveQueued: boolean;
}

/**
 * Applies a rule to the bookmarks matching its search – all of them, or only those among
 * `candidateIds` – changing only what is not already so (ADR 0045). Actions whose collection or
 * group is gone are skipped. One transaction; with `record`, one undoable audit entry.
 */
export function runRule(
  db: Db,
  userId: string,
  rule: RuleRow,
  candidateIds: string[] | undefined,
  options: RunOptions,
): RunResult {
  const now = options.now ?? new Date();
  return db.transaction((tx) => {
    const actions = ruleActions(rule).filter((action) => {
      if (action.type === 'addToCollection' || action.type === 'moveToCollection') {
        return collectionUsable(tx, userId, action.collectionId);
      }
      if (action.type === 'addToGroup') return groupExists(tx, userId, action.groupId);
      return true;
    });
    const matched = matchingBookmarkIds(db, userId, parseQuery(rule.query, now), candidateIds);
    const state = loadState(tx, matched);
    // Per action, the bookmarks it changes.
    const plan = actions.map((action) => ({
      action,
      ids: matched.filter((id) => {
        const s = state.get(id);
        return s !== undefined && changes(action, s, options.archiveAvailable);
      }),
    }));
    const affectedIds = matched.filter((id) => plan.some((step) => step.ids.includes(id)));

    let operationId: string | null = null;
    let archiveQueued = false;
    if (affectedIds.length > 0) {
      const snapshot = options.record ? takeSnapshot(tx, plan, state) : [];
      const added = new Map<string, string[]>();
      for (const step of plan) {
        if (step.ids.length === 0) continue;
        if (step.action.type === 'archive') archiveQueued = true;
        for (const [bookmarkId, itemId] of apply(tx, userId, step.action, step.ids)) {
          added.set(bookmarkId, [...(added.get(bookmarkId) ?? []), itemId]);
        }
      }
      for (const part of chunks(affectedIds)) {
        tx.update(bookmarks).set({ updatedAt: now }).where(inArray(bookmarks.id, part)).run();
      }
      for (const item of snapshot) {
        const items = added.get(item.id);
        if (items) item.addedDashboardItems = items;
      }
      // Nothing to restore when the run only queued archives.
      const undoable = snapshot.filter((item) => Object.keys(item).length > 1);
      if (undoable.length > 0) {
        operationId = tx
          .insert(auditLog)
          .values({
            userId,
            action: RULE_AUDIT_ACTION,
            params: JSON.stringify({ ruleId: rule.id, name: rule.name }),
            snapshot: JSON.stringify(undoable),
            affected: undoable.length,
            createdAt: now,
          })
          .returning({ id: auditLog.id })
          .get().id;
      }
    }
    tx.update(rules)
      .set({ lastRunAt: now, lastAffected: affectedIds.length })
      .where(eq(rules.id, rule.id))
      .run();
    return { affected: affectedIds.length, operationId, affectedIds, archiveQueued };
  });
}

type Plan = { action: RuleAction; ids: string[] }[];

/** The previous state of the fields the rule changes, per changed bookmark. */
function takeSnapshot(db: DbExecutor, plan: Plan, state: Map<string, State>): AuditSnapshot {
  const touched = (types: RuleAction['type'][]) =>
    new Set(plan.filter((step) => types.includes(step.action.type)).flatMap((step) => step.ids));
  const tagIds = touched(['addTags', 'removeTags']);
  const collectionIds = touched(['addToCollection', 'moveToCollection']);
  const statusIds = touched(['moveToCatalog']);
  const readIds = touched(['markRead']);
  const pinIds = touched(['pin']);
  const all = [...new Set(plan.flatMap((step) => step.ids))];
  const tagsBefore = snapshotTags(db, [...tagIds]);
  const collectionsBefore = snapshotCollections(db, [...collectionIds]);
  return all.map((id) => {
    const s = state.get(id);
    const item: AuditSnapshot[number] = { id };
    if (tagIds.has(id)) item.tags = tagsBefore.get(id) ?? [];
    if (collectionIds.has(id)) item.collections = collectionsBefore.get(id) ?? [];
    if (statusIds.has(id) && s) {
      item.status = s.status;
      item.trashedAt = s.trashedAt?.getTime() ?? null;
    }
    if (readIds.has(id) && s) item.readState = s.readState;
    if (pinIds.has(id) && s) item.pinned = s.pinned;
    return item;
  });
}

/** Applies one action; returns the cockpit links it created as [bookmarkId, itemId]. */
function apply(
  db: DbExecutor,
  userId: string,
  action: RuleAction,
  ids: string[],
): [string, string][] {
  switch (action.type) {
    case 'addTags': {
      const tagIds = resolveTagIds(db, userId, action.tags);
      for (const part of chunks(ids)) {
        db.insert(bookmarkTags)
          .values(
            part.flatMap((bookmarkId) =>
              tagIds.map((tagId) => ({ bookmarkId, tagId, origin: 'rule' as const })),
            ),
          )
          .onConflictDoNothing()
          .run();
      }
      return [];
    }
    case 'removeTags': {
      const keys = new Set(action.tags.map(tagKey));
      const tagIds = db
        .select({ id: tags.id, name: tags.name })
        .from(tags)
        .where(eq(tags.userId, userId))
        .all()
        .filter((tag) => keys.has(tagKey(tag.name)))
        .map((tag) => tag.id);
      if (tagIds.length === 0) return [];
      for (const part of chunks(ids)) {
        db.delete(bookmarkTags)
          .where(and(inArray(bookmarkTags.bookmarkId, part), inArray(bookmarkTags.tagId, tagIds)))
          .run();
      }
      return [];
    }
    case 'addToCollection':
      appendToCollection(db, ids, action.collectionId);
      return [];
    case 'moveToCollection':
      for (const part of chunks(ids)) {
        db.delete(bookmarkCollections)
          .where(
            and(
              inArray(bookmarkCollections.bookmarkId, part),
              sql`${bookmarkCollections.collectionId} <> ${action.collectionId}`,
            ),
          )
          .run();
      }
      appendToCollection(db, ids, action.collectionId);
      return [];
    case 'addToGroup':
      return ids.map((bookmarkId) => {
        const id = db
          .insert(dashboardItems)
          .values({
            userId,
            groupId: action.groupId,
            bookmarkId,
            sortOrder: nextSortOrder(
              db,
              dashboardItems,
              eq(dashboardItems.groupId, action.groupId),
            ),
          })
          .returning({ id: dashboardItems.id })
          .get().id;
        return [bookmarkId, id];
      });
    case 'archive':
      for (const id of ids) enqueueArchive(db, id);
      return [];
    case 'moveToCatalog':
      for (const part of chunks(ids)) {
        db.update(bookmarks).set({ status: 'catalog' }).where(inArray(bookmarks.id, part)).run();
      }
      return [];
    case 'markRead':
      for (const part of chunks(ids)) {
        db.update(bookmarks).set({ readState: 'read' }).where(inArray(bookmarks.id, part)).run();
      }
      return [];
    case 'pin':
      for (const part of chunks(ids)) {
        db.update(bookmarks).set({ pinned: true }).where(inArray(bookmarks.id, part)).run();
      }
      return [];
  }
}
