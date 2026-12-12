import {
  and,
  asc,
  bookmarkCollections,
  bookmarks,
  collections,
  dashboardGroups,
  dashboardItems,
  dashboardTabs,
  eq,
  inArray,
  ne,
  sql,
  uuidv7,
  type DbExecutor,
} from '@hort/db';
import type {
  Dashboard,
  DashboardGroup,
  DashboardTab,
  FromCollectionsResponse,
} from '@hort/shared';
import { assetUrl } from '../assets/store.js';

interface LoadFilter {
  tabId?: string;
  groupId?: string;
}

/**
 * The user's cockpit (or one tab / group of it) in three queries. Bookmarks in the trash
 * are hidden; they reappear when restored.
 */
export function loadDashboard(db: DbExecutor, userId: string, filter: LoadFilter = {}): Dashboard {
  const tabs = db
    .select()
    .from(dashboardTabs)
    .where(
      and(
        eq(dashboardTabs.userId, userId),
        filter.tabId ? eq(dashboardTabs.id, filter.tabId) : undefined,
      ),
    )
    .orderBy(asc(dashboardTabs.sortOrder), asc(dashboardTabs.id))
    .all();
  const groups = db
    .select()
    .from(dashboardGroups)
    .where(
      and(
        eq(dashboardGroups.userId, userId),
        filter.tabId ? eq(dashboardGroups.tabId, filter.tabId) : undefined,
        filter.groupId ? eq(dashboardGroups.id, filter.groupId) : undefined,
      ),
    )
    .orderBy(asc(dashboardGroups.column), asc(dashboardGroups.sortOrder), asc(dashboardGroups.id))
    .all();
  const items = db
    .select({
      id: dashboardItems.id,
      groupId: dashboardItems.groupId,
      color: dashboardItems.color,
      bookmarkId: bookmarks.id,
      url: bookmarks.url,
      title: bookmarks.title,
      faviconAssetId: bookmarks.faviconAssetId,
    })
    .from(dashboardItems)
    .innerJoin(bookmarks, eq(bookmarks.id, dashboardItems.bookmarkId))
    .where(
      and(
        eq(dashboardItems.userId, userId),
        // The cockpit shows active bookmarks only: trash and catalog keep their placements hidden.
        eq(bookmarks.status, 'active'),
        filter.groupId ? eq(dashboardItems.groupId, filter.groupId) : undefined,
        filter.tabId
          ? inArray(
              dashboardItems.groupId,
              groups.map((g) => g.id),
            )
          : undefined,
      ),
    )
    .orderBy(asc(dashboardItems.sortOrder), asc(dashboardItems.id))
    .all();

  const groupMap = new Map<string, DashboardGroup>();
  for (const g of groups) {
    groupMap.set(g.id, {
      id: g.id,
      tabId: g.tabId,
      name: g.name,
      color: g.color,
      column: g.column,
      sortMode: g.sortMode,
      items: [],
    });
  }
  for (const item of items) {
    groupMap.get(item.groupId)?.items.push({
      id: item.id,
      color: item.color,
      bookmark: {
        id: item.bookmarkId,
        url: item.url,
        title: item.title,
        faviconUrl: assetUrl(item.faviconAssetId),
      },
    });
  }
  const tabMap = new Map<string, DashboardTab>(
    tabs.map((t) => [
      t.id,
      { id: t.id, name: t.name, color: t.color, columns: t.columns, groups: [] },
    ]),
  );
  for (const group of groupMap.values()) tabMap.get(group.tabId)?.groups.push(group);
  return { tabs: [...tabMap.values()] };
}

/** Next sort order at the end of a list. */
export function nextSortOrder(
  db: DbExecutor,
  table: typeof dashboardTabs | typeof dashboardGroups | typeof dashboardItems,
  where: ReturnType<typeof eq> | undefined,
): number {
  const row = db
    .select({ max: sql<number | null>`max(${table.sortOrder})` })
    .from(table)
    .where(where)
    .get();
  return (row?.max ?? -1) + 1;
}

const FROM_COLLECTIONS_MAX_COLUMNS = 4;

/**
 * Builds cockpit tabs from collections: each selected collection becomes a tab, its child
 * collections become groups (deeper levels are folded into their top child), bookmarks
 * directly in the selected collection go into a first group named after it, or `looseGroupName`
 * when there are child groups beside it.
 */
export function createFromCollections(
  db: DbExecutor,
  userId: string,
  collectionIds: string[],
  /** Set: everything goes into one new tab with this name, one group per collection. */
  oneTab?: string,
  looseGroupName?: string,
): FromCollectionsResponse | null {
  const all = db
    .select({
      id: collections.id,
      parentId: collections.parentId,
      name: collections.name,
      sortOrder: collections.sortOrder,
    })
    .from(collections)
    .where(eq(collections.userId, userId))
    .orderBy(asc(collections.sortOrder), asc(collections.id))
    .all();
  const byId = new Map(all.map((c) => [c.id, c]));
  const selected = collectionIds.map((id) => byId.get(id));
  if (selected.some((c) => c === undefined)) return null;

  const children = new Map<string, typeof all>();
  for (const c of all) {
    if (!c.parentId) continue;
    const list = children.get(c.parentId) ?? [];
    list.push(c);
    children.set(c.parentId, list);
  }
  const descendants = (id: string): string[] => [
    id,
    ...(children.get(id) ?? []).flatMap((c) => descendants(c.id)),
  ];

  const bookmarksIn = (ids: string[]) =>
    ids.length === 0
      ? []
      : db
          .selectDistinct({ id: bookmarks.id, createdAt: bookmarks.createdAt })
          .from(bookmarkCollections)
          .innerJoin(bookmarks, eq(bookmarks.id, bookmarkCollections.bookmarkId))
          .where(
            and(
              inArray(bookmarkCollections.collectionId, ids),
              eq(bookmarks.userId, userId),
              ne(bookmarks.status, 'trashed'),
              // The cockpit holds web links (notes and uploads have no address, ADR 0060).
              eq(bookmarks.type, 'link'),
            ),
          )
          .orderBy(asc(bookmarks.createdAt), asc(bookmarks.id))
          .all()
          .map((b) => b.id);

  let tabsCreated = 0;
  let groupsCreated = 0;
  let itemsCreated = 0;
  let firstTabId: string | null = null;
  let tabOrder = nextSortOrder(db, dashboardTabs, eq(dashboardTabs.userId, userId));

  // One tab: each chosen collection becomes a group with the bookmarks of all its levels.
  const plan: { name: string; groups: { name: string; bookmarkIds: string[] }[] }[] =
    oneTab === undefined
      ? []
      : [
          {
            name: oneTab,
            groups: selected.flatMap((c) =>
              c ? [{ name: c.name, bookmarkIds: bookmarksIn(descendants(c.id)) }] : [],
            ),
          },
        ];
  for (const collection of oneTab === undefined ? selected : []) {
    if (!collection) continue;
    const groupSources: { name: string; bookmarkIds: string[] }[] = [];
    const direct = bookmarksIn([collection.id]);
    const childCollections = children.get(collection.id) ?? [];
    if (direct.length > 0) {
      const name =
        childCollections.length > 0 ? (looseGroupName ?? collection.name) : collection.name;
      groupSources.push({ name, bookmarkIds: direct });
    }
    for (const child of childCollections) {
      groupSources.push({ name: child.name, bookmarkIds: bookmarksIn(descendants(child.id)) });
    }
    plan.push({ name: collection.name, groups: groupSources });
  }

  for (const { name, groups: groupSources } of plan) {
    const columns = Math.max(1, Math.min(FROM_COLLECTIONS_MAX_COLUMNS, groupSources.length));

    const tabId = uuidv7();
    db.insert(dashboardTabs)
      .values({ id: tabId, userId, name, columns, sortOrder: tabOrder++ })
      .run();
    firstTabId ??= tabId;
    tabsCreated += 1;

    groupSources.forEach((source, index) => {
      const groupId = uuidv7();
      db.insert(dashboardGroups)
        .values({
          id: groupId,
          userId,
          tabId,
          name: source.name,
          // Fill columns left to right, row by row.
          column: (index % columns) + 1,
          sortOrder: Math.floor(index / columns),
        })
        .run();
      groupsCreated += 1;
      const rows = source.bookmarkIds.map((bookmarkId, i) => ({
        id: uuidv7(),
        userId,
        groupId,
        bookmarkId,
        sortOrder: i,
      }));
      for (let i = 0; i < rows.length; i += 400)
        db.insert(dashboardItems)
          .values(rows.slice(i, i + 400))
          .run();
      itemsCreated += rows.length;
    });
  }
  return { tabsCreated, groupsCreated, itemsCreated, firstTabId };
}
