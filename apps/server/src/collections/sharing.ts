import {
  and,
  bookmarkCollections,
  bookmarks,
  collectionMembers,
  collections,
  desc,
  eq,
  inArray,
  lt,
  ne,
  or,
  sql,
  users,
  type Db,
  type DbExecutor,
  type UserRow,
} from '@hort/db';
import { enqueueJob } from '@hort/jobs';
import {
  dashboardColorSchema,
  normalizeUrl,
  type CollectionAccess,
  type CollectionMember,
  type CreateSharedBookmarkRequest,
  type MemberRole,
  type SharedBookmarkList,
  type SharedCollection,
  type UpdateSharedBookmarkRequest,
} from '@hort/shared';
import { archivesOnSave, enqueueArchive } from '../archive/service.js';
import { loadCollectionTree } from '../bookmarks/collections.js';
import { FETCH_METADATA } from '../bookmarks/fetch-metadata-job.js';
import { loadRelations } from '../bookmarks/relations.js';
import { toApiBookmark } from '../bookmarks/serialize.js';
import { setBookmarkTags } from '../bookmarks/tags.js';
import { AppError } from '../errors.js';
import { emitBookmarkEvent } from '../webhooks/service.js';

const RANK: Record<CollectionAccess, number> = { viewer: 1, editor: 2, admin: 3, owner: 4 };
const atLeast = (access: CollectionAccess, needed: CollectionAccess) =>
  RANK[access] >= RANK[needed];

interface Access {
  access: CollectionAccess;
  ownerId: string;
  /** The collection the membership is on (the shared root seen by the member). */
  rootId: string;
}

/**
 * How `userId` may use a collection: as its owner, or through a membership on it or one of its
 * ancestors (the strongest role wins). Null when the user has no access at all.
 */
export function collectionAccess(
  db: DbExecutor,
  userId: string,
  collectionId: string,
): Access | null {
  const collection = db
    .select({ id: collections.id, userId: collections.userId })
    .from(collections)
    .where(eq(collections.id, collectionId))
    .get();
  if (!collection) return null;
  if (collection.userId === userId)
    return { access: 'owner', ownerId: userId, rootId: collectionId };
  const tree = loadCollectionTree(db, collection.userId);
  const chain: string[] = [];
  let current: string | null = collectionId;
  while (current && chain.length < 100 && !chain.includes(current)) {
    chain.push(current);
    current = tree.byId.get(current)?.parentId ?? null;
  }
  const memberships = db
    .select()
    .from(collectionMembers)
    .where(
      and(eq(collectionMembers.userId, userId), inArray(collectionMembers.collectionId, chain)),
    )
    .all();
  let best: Access | null = null;
  for (const membership of memberships) {
    if (!best || RANK[membership.role] > RANK[best.access]) {
      best = {
        access: membership.role,
        ownerId: collection.userId,
        rootId: membership.collectionId,
      };
    }
  }
  return best;
}

/** Access of at least `needed`; otherwise NOT_FOUND (no access) or FORBIDDEN (too little). */
export function requireAccess(
  db: DbExecutor,
  userId: string,
  collectionId: string,
  needed: CollectionAccess,
): Access {
  const found = collectionAccess(db, userId, collectionId);
  if (!found) throw new AppError('NOT_FOUND', 'Collection not found');
  if (!atLeast(found.access, needed)) throw new AppError('FORBIDDEN', `Needs the ${needed} role`);
  return found;
}

/** Member counts per collection of an owner (for the owner's collection list). */
export function memberCounts(db: DbExecutor, ownerId: string): Map<string, number> {
  const rows = db
    .select({ collectionId: collectionMembers.collectionId, n: sql<number>`count(*)` })
    .from(collectionMembers)
    .innerJoin(collections, eq(collections.id, collectionMembers.collectionId))
    .where(eq(collections.userId, ownerId))
    .groupBy(collectionMembers.collectionId)
    .all();
  return new Map(rows.map((row) => [row.collectionId, row.n]));
}

export function listMembers(db: Db, userId: string, collectionId: string): CollectionMember[] {
  requireAccess(db, userId, collectionId, 'admin');
  return db
    .select({
      userId: collectionMembers.userId,
      email: users.email,
      role: collectionMembers.role,
      addedAt: collectionMembers.createdAt,
    })
    .from(collectionMembers)
    .innerJoin(users, eq(users.id, collectionMembers.userId))
    .where(eq(collectionMembers.collectionId, collectionId))
    .orderBy(collectionMembers.createdAt)
    .all()
    .map((row) => ({ ...row, addedAt: row.addedAt.toISOString() }));
}

export function addMember(
  db: Db,
  actor: UserRow,
  collectionId: string,
  input: { email: string; role: MemberRole },
): CollectionMember {
  const { ownerId } = requireAccess(db, actor.id, collectionId, 'admin');
  const smart = db
    .select({ isSmart: collections.isSmart })
    .from(collections)
    .where(eq(collections.id, collectionId))
    .get()?.isSmart;
  // A saved search runs over the owner's whole library (ADR 0044).
  if (smart)
    throw new AppError('VALIDATION_FAILED', 'Smart lists cannot be shared', [
      { path: [], code: 'smart_list' },
    ]);
  const member = db.select().from(users).where(eq(users.email, input.email)).get();
  // The reasons (`issues[].code`) let the app say what is wrong in the reader's language.
  if (!member)
    throw new AppError('NOT_FOUND', 'No account with this email on this instance', [
      { path: ['email'], code: 'no_account' },
    ]);
  if (member.id === ownerId)
    throw new AppError('CONFLICT', 'The owner has access already', [
      { path: ['email'], code: 'is_owner' },
    ]);
  const existing = db
    .select()
    .from(collectionMembers)
    .where(
      and(
        eq(collectionMembers.collectionId, collectionId),
        eq(collectionMembers.userId, member.id),
      ),
    )
    .get();
  if (existing)
    throw new AppError('CONFLICT', 'Already a member', [
      { path: ['email'], code: 'already_member' },
    ]);
  const now = new Date();
  db.insert(collectionMembers)
    .values({
      collectionId,
      userId: member.id,
      role: input.role,
      addedBy: actor.id,
      createdAt: now,
    })
    .run();
  return { userId: member.id, email: member.email, role: input.role, addedAt: now.toISOString() };
}

export function updateMember(
  db: Db,
  actorId: string,
  collectionId: string,
  memberId: string,
  role: MemberRole,
): CollectionMember {
  requireAccess(db, actorId, collectionId, 'admin');
  const changed = db
    .update(collectionMembers)
    .set({ role })
    .where(
      and(eq(collectionMembers.collectionId, collectionId), eq(collectionMembers.userId, memberId)),
    )
    .run();
  if (changed.changes === 0) throw new AppError('NOT_FOUND', 'Member not found');
  const member = listMembers(db, actorId, collectionId).find((m) => m.userId === memberId);
  if (!member) throw new AppError('NOT_FOUND', 'Member not found');
  return member;
}

/** Admins remove members; every member may remove themself (leave). */
export function removeMember(db: Db, actorId: string, collectionId: string, memberId: string) {
  if (actorId !== memberId) requireAccess(db, actorId, collectionId, 'admin');
  const removed = db
    .delete(collectionMembers)
    .where(
      and(eq(collectionMembers.collectionId, collectionId), eq(collectionMembers.userId, memberId)),
    )
    .run();
  if (removed.changes === 0) throw new AppError('NOT_FOUND', 'Member not found');
}

const colorOf = (value: string | null) => {
  const parsed = dashboardColorSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

/** Bookmarks of the owner in a collection subtree (trash excluded). */
function subtreeCondition(db: DbExecutor, ownerId: string, collectionId: string) {
  const scope = loadCollectionTree(db, ownerId).descendants(collectionId);
  return and(
    eq(bookmarks.userId, ownerId),
    ne(bookmarks.status, 'trashed'),
    inArray(
      bookmarks.id,
      db
        .select({ id: bookmarkCollections.bookmarkId })
        .from(bookmarkCollections)
        .where(inArray(bookmarkCollections.collectionId, scope)),
    ),
  );
}

function sharedSummary(db: DbExecutor, collectionId: string, role: MemberRole): SharedCollection {
  const row = db
    .select({
      id: collections.id,
      name: collections.name,
      color: collections.color,
      ownerId: collections.userId,
      ownerEmail: users.email,
    })
    .from(collections)
    .innerJoin(users, eq(users.id, collections.userId))
    .where(eq(collections.id, collectionId))
    .get();
  if (!row) throw new AppError('NOT_FOUND', 'Collection not found');
  const count =
    db
      .select({ n: sql<number>`count(*)` })
      .from(bookmarks)
      .where(subtreeCondition(db, row.ownerId, collectionId))
      .get()?.n ?? 0;
  return {
    id: row.id,
    name: row.name,
    color: colorOf(row.color),
    ownerEmail: row.ownerEmail,
    role,
    bookmarks: count,
  };
}

/** Collections shared with the user (the ones the memberships are on). */
export function sharedWithMe(db: Db, userId: string): SharedCollection[] {
  return db
    .select()
    .from(collectionMembers)
    .where(eq(collectionMembers.userId, userId))
    .orderBy(collectionMembers.createdAt)
    .all()
    .map((membership) => sharedSummary(db, membership.collectionId, membership.role));
}

/** A member's view of a shared collection (also works for the owner). */
export function sharedBookmarks(
  db: Db,
  userId: string,
  collectionId: string,
  query: { cursor?: string | undefined; limit: number; q?: string | undefined },
): SharedBookmarkList {
  const { ownerId, access } = requireAccess(db, userId, collectionId, 'viewer');
  const words = (query.q ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10);
  const textMatch = words.map((word) => {
    const pattern = `%${word.replace(/[\\%_]/g, '\\$&')}%`;
    const match = (
      column:
        | typeof bookmarks.title
        | typeof bookmarks.url
        | typeof bookmarks.description
        | typeof bookmarks.note,
    ) => sql`lower(${column}) like ${pattern} escape '\\'`;
    return or(
      match(bookmarks.title),
      match(bookmarks.url),
      match(bookmarks.description),
      match(bookmarks.note),
    );
  });
  const rows = db
    .select()
    .from(bookmarks)
    .where(
      and(
        subtreeCondition(db, ownerId, collectionId),
        ...textMatch,
        query.cursor ? lt(bookmarks.id, query.cursor) : undefined,
      ),
    )
    .orderBy(desc(bookmarks.id))
    .limit(query.limit + 1)
    .all();
  const page = rows.slice(0, query.limit);
  const relations = loadRelations(
    db,
    ownerId,
    page.map((row) => row.id),
  );
  const role: MemberRole = access === 'owner' ? 'admin' : access;
  return {
    collection: sharedSummary(db, collectionId, role),
    items: page.map((row) => toApiBookmark(row, relations.get(row.id))),
    nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
  };
}

function bookmarkInSubtree(
  db: DbExecutor,
  ownerId: string,
  collectionId: string,
  bookmarkId: string,
) {
  const row = db
    .select()
    .from(bookmarks)
    .where(and(eq(bookmarks.id, bookmarkId), subtreeCondition(db, ownerId, collectionId)))
    .get();
  if (!row) throw new AppError('NOT_FOUND', 'Bookmark not found in this collection');
  return row;
}

const apiBookmark = (db: DbExecutor, ownerId: string, id: string) => {
  const row = db.select().from(bookmarks).where(eq(bookmarks.id, id)).get();
  if (!row) throw new AppError('NOT_FOUND', 'Bookmark not found');
  return toApiBookmark(row, loadRelations(db, ownerId, [id]).get(id));
};

/** An editor adds a bookmark: it belongs to the owner and lands in the shared collection. */
export function createSharedBookmark(
  db: Db,
  userId: string,
  collectionId: string,
  input: CreateSharedBookmarkRequest,
  options: { archive: boolean },
) {
  const { ownerId } = requireAccess(db, userId, collectionId, 'editor');
  const owner = db.select().from(users).where(eq(users.id, ownerId)).get();
  const id = db.transaction((tx) => {
    const created = tx
      .insert(bookmarks)
      .values({
        userId: ownerId,
        url: input.url,
        normalizedUrl: normalizeUrl(input.url),
        title: input.title ?? '',
        description: input.description ?? '',
        note: input.note ?? '',
        source: 'api',
        metadataState: 'pending',
      })
      .returning({ id: bookmarks.id })
      .get();
    tx.insert(bookmarkCollections).values({ bookmarkId: created.id, collectionId }).run();
    if (input.tags) setBookmarkTags(tx, ownerId, created.id, input.tags);
    enqueueJob(
      tx,
      FETCH_METADATA,
      { bookmarkId: created.id, applyRules: true },
      { dedupeKey: `${FETCH_METADATA}:${created.id}`, maxAttempts: 3 },
    );
    if (options.archive && owner && archivesOnSave(owner.settings)) enqueueArchive(tx, created.id);
    return created.id;
  });
  emitBookmarkEvent(db, ownerId, 'bookmark.created', [id]);
  return apiBookmark(db, ownerId, id);
}

export function updateSharedBookmark(
  db: Db,
  userId: string,
  collectionId: string,
  bookmarkId: string,
  input: UpdateSharedBookmarkRequest,
) {
  const { ownerId } = requireAccess(db, userId, collectionId, 'editor');
  const existing = bookmarkInSubtree(db, ownerId, collectionId, bookmarkId);
  const { tags, ...changes } = input;
  const urlChanged = changes.url !== undefined && changes.url !== existing.url;
  db.transaction((tx) => {
    tx.update(bookmarks)
      .set({
        ...(changes.title !== undefined ? { title: changes.title } : {}),
        ...(changes.description !== undefined ? { description: changes.description } : {}),
        ...(changes.note !== undefined ? { note: changes.note } : {}),
        ...(urlChanged && changes.url
          ? {
              url: changes.url,
              normalizedUrl: normalizeUrl(changes.url),
              metadataState: 'pending' as const,
            }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(bookmarks.id, bookmarkId))
      .run();
    if (tags) setBookmarkTags(tx, ownerId, bookmarkId, tags);
  });
  emitBookmarkEvent(db, ownerId, 'bookmark.updated', [bookmarkId]);
  return apiBookmark(db, ownerId, bookmarkId);
}

/**
 * Takes a bookmark out of the shared collection (and its sub-collections). If it is then in no
 * collection of the owner at all, it goes to the owner's trash (restorable there).
 */
export function removeSharedBookmark(
  db: Db,
  userId: string,
  collectionId: string,
  bookmarkId: string,
) {
  const { ownerId } = requireAccess(db, userId, collectionId, 'editor');
  bookmarkInSubtree(db, ownerId, collectionId, bookmarkId);
  const scope = loadCollectionTree(db, ownerId).descendants(collectionId);
  const trashed = db.transaction((tx) => {
    tx.delete(bookmarkCollections)
      .where(
        and(
          eq(bookmarkCollections.bookmarkId, bookmarkId),
          inArray(bookmarkCollections.collectionId, scope),
        ),
      )
      .run();
    const elsewhere = tx
      .select({ id: bookmarkCollections.collectionId })
      .from(bookmarkCollections)
      .where(eq(bookmarkCollections.bookmarkId, bookmarkId))
      .get();
    const now = new Date();
    tx.update(bookmarks)
      .set(elsewhere ? { updatedAt: now } : { status: 'trashed', trashedAt: now, updatedAt: now })
      .where(eq(bookmarks.id, bookmarkId))
      .run();
    return !elsewhere;
  });
  emitBookmarkEvent(db, ownerId, 'bookmark.updated', [bookmarkId]);
  return { trashed };
}
