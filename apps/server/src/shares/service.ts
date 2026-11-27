import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  and,
  asc,
  bookmarkCollections,
  bookmarks,
  bookmarkTags,
  collections,
  dashboardGroups,
  dashboardItems,
  dashboardTabs,
  desc,
  eq,
  inArray,
  instanceSettings,
  ne,
  shares,
  sql,
  tags,
  type Db,
  type DbExecutor,
  type ShareRow,
} from '@hort/db';
import {
  SHARE_ACCESS_TTL_MS,
  SHARE_MAX_LINKS,
  type PublicLink,
  type PublicShare,
  type Share,
  type ShareKind,
} from '@hort/shared';
import { z } from 'zod';
import { loadCollectionTree } from '../bookmarks/collections.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const SECRET_KEY = 'shareSecret';

export const newShareToken = () => randomBytes(24).toString('base64url');

export const expiryFromDays = (days: number | null | undefined, now = new Date()) =>
  days ? new Date(now.getTime() + days * DAY_MS) : null;

/** Name of the shared thing for its owner: collection path or tab name; null when gone. */
function targetNames(db: DbExecutor, userId: string): (row: ShareRow) => string | null {
  const tree = loadCollectionTree(db, userId);
  const paths = new Map(tree.ordered().map((node) => [node.id, node.path]));
  const tabNames = new Map(
    db
      .select({ id: dashboardTabs.id, name: dashboardTabs.name })
      .from(dashboardTabs)
      .where(eq(dashboardTabs.userId, userId))
      .all()
      .map((tab) => [tab.id, tab.name]),
  );
  return (row) =>
    row.kind === 'collection'
      ? (paths.get(row.collectionId ?? '') ?? null)
      : (tabNames.get(row.tabId ?? '') ?? null);
}

function toShare(row: ShareRow, targetName: string): Share {
  return {
    id: row.id,
    kind: row.kind,
    targetId: (row.kind === 'collection' ? row.collectionId : row.tabId) ?? '',
    targetName,
    token: row.token,
    hasPassword: row.passwordHash !== null,
    includeSubcollections: row.includeSubcollections,
    includeNotesAndTags: row.includeNotesAndTags,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    viewCount: row.viewCount,
    lastViewedAt: row.lastViewedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function listShares(
  db: Db,
  userId: string,
  filter: { kind?: ShareKind | undefined; targetId?: string | undefined } = {},
): Share[] {
  const conditions = [eq(shares.userId, userId)];
  if (filter.kind) conditions.push(eq(shares.kind, filter.kind));
  if (filter.targetId) {
    conditions.push(
      filter.kind === 'tab'
        ? eq(shares.tabId, filter.targetId)
        : filter.kind === 'collection'
          ? eq(shares.collectionId, filter.targetId)
          : sql`(${shares.collectionId} = ${filter.targetId} or ${shares.tabId} = ${filter.targetId})`,
    );
  }
  const rows = db
    .select()
    .from(shares)
    .where(and(...conditions))
    .orderBy(desc(shares.createdAt))
    .all();
  const name = targetNames(db, userId);
  return rows.flatMap((row) => {
    const targetName = name(row);
    return targetName === null ? [] : [toShare(row, targetName)];
  });
}

export function getOwnShare(db: Db, userId: string, id: string): Share | null {
  return listShares(db, userId).find((share) => share.id === id) ?? null;
}

/**
 * True when the user owns the collection or tab. Smart lists do not count: their saved search
 * runs over the whole library (ADR 0044).
 */
export function ownsTarget(db: DbExecutor, userId: string, kind: ShareKind, targetId: string) {
  if (kind === 'collection') {
    const row = db
      .select({ isSmart: collections.isSmart })
      .from(collections)
      .where(and(eq(collections.id, targetId), eq(collections.userId, userId)))
      .get();
    return row !== undefined && !row.isSmart;
  }
  return (
    db
      .select({ id: dashboardTabs.id })
      .from(dashboardTabs)
      .where(and(eq(dashboardTabs.id, targetId), eq(dashboardTabs.userId, userId)))
      .get() !== undefined
  );
}

// ---------- visitors ----------

/** The share for a public token, or null if unknown or expired (both look the same: 404). */
export function findActiveShare(db: Db, token: string, now = new Date()): ShareRow | null {
  const row = db.select().from(shares).where(eq(shares.token, token)).get();
  if (!row) return null;
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return null;
  return row;
}

export function recordView(db: Db, shareId: string, now = new Date()): void {
  db.update(shares)
    .set({ viewCount: sql`${shares.viewCount} + 1`, lastViewedAt: now })
    .where(eq(shares.id, shareId))
    .run();
}

/** Instance-wide random key for signing unlock grants; created on first use. */
function shareSecret(db: Db): Buffer {
  const stored = db
    .select()
    .from(instanceSettings)
    .where(eq(instanceSettings.key, SECRET_KEY))
    .get();
  const parsed = z.string().length(64).safeParse(stored?.value);
  if (parsed.success) return Buffer.from(parsed.data, 'hex');
  const secret = randomBytes(32).toString('hex');
  db.insert(instanceSettings)
    .values({ key: SECRET_KEY, value: secret })
    .onConflictDoNothing()
    .run();
  // Another request may have won the race: read back what is stored.
  return shareSecret(db);
}

function sign(db: Db, share: ShareRow, expiresMs: number): string {
  // The password hash is part of the signature: changing the password ends every open grant.
  return createHmac('sha256', shareSecret(db))
    .update(`${share.id}.${String(expiresMs)}.${share.passwordHash ?? ''}`)
    .digest('base64url');
}

/** A signed "unlocked" grant for a password-protected share: `<expires>.<signature>`. */
export function createAccessGrant(db: Db, share: ShareRow, now = new Date()) {
  const expiresMs = now.getTime() + SHARE_ACCESS_TTL_MS;
  return {
    access: `${String(expiresMs)}.${sign(db, share, expiresMs)}`,
    expiresAt: new Date(expiresMs),
  };
}

export function verifyAccessGrant(
  db: Db,
  share: ShareRow,
  access: string | undefined,
  now = new Date(),
): boolean {
  if (share.passwordHash === null) return true;
  const match = access ? /^(\d{13})\.([\w-]{43})$/.exec(access) : null;
  if (!match?.[1] || !match[2]) return false;
  const expiresMs = Number(match[1]);
  if (expiresMs <= now.getTime()) return false;
  const expected = Buffer.from(sign(db, share, expiresMs));
  const given = Buffer.from(match[2]);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

interface LinkRow {
  id: string;
  title: string;
  url: string;
  description: string;
  note: string;
  faviconAssetId: string | null;
}

const linkColumns = {
  id: bookmarks.id,
  title: bookmarks.title,
  url: bookmarks.url,
  description: bookmarks.description,
  note: bookmarks.note,
  faviconAssetId: bookmarks.faviconAssetId,
};

function tagsByBookmark(db: Db, ids: string[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  if (ids.length === 0) return map;
  const rows = db
    .select({ bookmarkId: bookmarkTags.bookmarkId, name: tags.name })
    .from(bookmarkTags)
    .innerJoin(tags, eq(tags.id, bookmarkTags.tagId))
    .where(inArray(bookmarkTags.bookmarkId, ids))
    .all();
  for (const row of rows) map.set(row.bookmarkId, [...(map.get(row.bookmarkId) ?? []), row.name]);
  for (const list of map.values()) list.sort((a, b) => a.localeCompare(b));
  return map;
}

/**
 * The public content of a share. Only what a visitor may see: no ids, no owner, no trashed
 * bookmarks, no preview images; notes and tags only when enabled. `faviconUrl` is built by the
 * caller (it depends on the access grant).
 */
export function buildPublicShare(
  db: Db,
  share: ShareRow,
  faviconUrl: (assetId: string) => string,
): PublicShare | null {
  const toLink = (row: LinkRow, tagMap: Map<string, string[]>): PublicLink => ({
    title: row.title || row.url,
    url: row.url,
    description: row.description,
    faviconUrl: row.faviconAssetId ? faviconUrl(row.faviconAssetId) : null,
    ...(share.includeNotesAndTags ? { note: row.note, tags: tagMap.get(row.id) ?? [] } : {}),
  });
  const expiresAt = share.expiresAt?.toISOString() ?? null;

  if (share.kind === 'collection') {
    const tree = loadCollectionTree(db, share.userId);
    const rootId = share.collectionId ?? '';
    const root = tree.byId.get(rootId);
    if (!root) return null;
    const included = new Set(share.includeSubcollections ? tree.descendants(rootId) : [rootId]);
    const nodes = tree.ordered().filter((node) => included.has(node.id));
    const rootPath = nodes.find((node) => node.id === rootId)?.path ?? root.name;
    const rows = db
      .select({ ...linkColumns, collectionId: bookmarkCollections.collectionId })
      .from(bookmarkCollections)
      .innerJoin(bookmarks, eq(bookmarks.id, bookmarkCollections.bookmarkId))
      .where(
        and(
          inArray(bookmarkCollections.collectionId, [...included]),
          eq(bookmarks.userId, share.userId),
          ne(bookmarks.status, 'trashed'),
        ),
      )
      .orderBy(asc(bookmarkCollections.sortOrder), asc(bookmarks.title))
      .limit(SHARE_MAX_LINKS + 1)
      .all();
    const truncated = rows.length > SHARE_MAX_LINKS;
    const kept = rows.slice(0, SHARE_MAX_LINKS);
    const tagMap = share.includeNotesAndTags
      ? tagsByBookmark(db, [...new Set(kept.map((row) => row.id))])
      : new Map<string, string[]>();
    const sections = nodes
      .map((node) => ({
        path: node.id === rootId ? '' : node.path.slice(rootPath.length + 3),
        links: kept.filter((row) => row.collectionId === node.id).map((row) => toLink(row, tagMap)),
      }))
      .filter((section) => section.path === '' || section.links.length > 0);
    return { kind: 'collection', title: root.name, sections, expiresAt, truncated };
  }

  const tab = db
    .select()
    .from(dashboardTabs)
    .where(and(eq(dashboardTabs.id, share.tabId ?? ''), eq(dashboardTabs.userId, share.userId)))
    .get();
  if (!tab) return null;
  const groups = db
    .select()
    .from(dashboardGroups)
    .where(eq(dashboardGroups.tabId, tab.id))
    .orderBy(asc(dashboardGroups.column), asc(dashboardGroups.sortOrder))
    .all();
  const rows =
    groups.length === 0
      ? []
      : db
          .select({ ...linkColumns, groupId: dashboardItems.groupId })
          .from(dashboardItems)
          .innerJoin(bookmarks, eq(bookmarks.id, dashboardItems.bookmarkId))
          .where(
            and(
              inArray(
                dashboardItems.groupId,
                groups.map((group) => group.id),
              ),
              // Catalog and trash links are hidden in the cockpit, so here too.
              eq(bookmarks.status, 'active'),
            ),
          )
          .orderBy(asc(dashboardItems.sortOrder))
          .limit(SHARE_MAX_LINKS + 1)
          .all();
  const truncated = rows.length > SHARE_MAX_LINKS;
  const kept = rows.slice(0, SHARE_MAX_LINKS);
  const tagMap = share.includeNotesAndTags
    ? tagsByBookmark(
        db,
        kept.map((row) => row.id),
      )
    : new Map<string, string[]>();
  return {
    kind: 'tab',
    title: tab.name,
    columns: tab.columns,
    groups: groups.map((group) => ({
      name: group.name,
      color: group.color,
      column: Math.min(group.column, tab.columns),
      sortMode: group.sortMode,
      links: kept.filter((row) => row.groupId === group.id).map((row) => toLink(row, tagMap)),
    })),
    expiresAt,
    truncated,
  };
}

/** True when the asset is the favicon of a link visible through the share (one query). */
export function shareShowsAsset(db: Db, share: ShareRow, assetId: string): boolean {
  if (share.kind === 'collection') {
    const tree = loadCollectionTree(db, share.userId);
    const rootId = share.collectionId ?? '';
    if (!tree.byId.has(rootId)) return false;
    const included = share.includeSubcollections ? tree.descendants(rootId) : [rootId];
    return (
      db
        .select({ id: bookmarks.id })
        .from(bookmarkCollections)
        .innerJoin(bookmarks, eq(bookmarks.id, bookmarkCollections.bookmarkId))
        .where(
          and(
            inArray(bookmarkCollections.collectionId, included),
            eq(bookmarks.userId, share.userId),
            eq(bookmarks.faviconAssetId, assetId),
            ne(bookmarks.status, 'trashed'),
          ),
        )
        .limit(1)
        .get() !== undefined
    );
  }
  return (
    db
      .select({ id: bookmarks.id })
      .from(dashboardItems)
      .innerJoin(dashboardGroups, eq(dashboardGroups.id, dashboardItems.groupId))
      .innerJoin(bookmarks, eq(bookmarks.id, dashboardItems.bookmarkId))
      .where(
        and(
          eq(dashboardGroups.tabId, share.tabId ?? ''),
          eq(bookmarks.userId, share.userId),
          eq(bookmarks.faviconAssetId, assetId),
          eq(bookmarks.status, 'active'),
        ),
      )
      .limit(1)
      .get() !== undefined
  );
}
