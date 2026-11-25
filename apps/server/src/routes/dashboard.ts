import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  and,
  bookmarks,
  dashboardGroups,
  dashboardItems,
  dashboardTabs,
  eq,
  ne,
  type DbExecutor,
} from '@hort/db';
import { enqueueJob } from '@hort/jobs';
import {
  createGroupRequestSchema,
  createItemRequestSchema,
  createTabRequestSchema,
  dashboardGroupSchema,
  dashboardItemSchema,
  dashboardSchema,
  dashboardTabSchema,
  fromCollectionsRequestSchema,
  fromCollectionsResponseSchema,
  normalizeUrl,
  updateGroupRequestSchema,
  updateItemRequestSchema,
  updateTabRequestSchema,
  type DashboardGroup,
  type DashboardTab,
} from '@hort/shared';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import { FETCH_METADATA } from '../bookmarks/fetch-metadata-job.js';
import { createFromCollections, loadDashboard, nextSortOrder } from '../dashboard/service.js';
import { AppError } from '../errors.js';
import { json, jsonBody, jsonError } from './openapi.js';

const security = [{ session: [] }];
const tags = ['Cockpit'];
const idParam = z.object({
  id: z
    .string()
    .min(1)
    .openapi({ param: { name: 'id', in: 'path' } }),
});
const unauthorized = jsonError('Not signed in (UNAUTHORIZED).');
const notFound = jsonError('Not found (NOT_FOUND).');
const invalid = jsonError('Invalid input (VALIDATION_FAILED).');

function route<M extends 'get' | 'post' | 'patch' | 'delete', P extends string>(
  method: M,
  path: P,
  summary: string,
) {
  return { method, path, summary, tags, security };
}

const getDashboard = createRoute({
  ...route('get', '/dashboard', 'The whole cockpit: tabs → groups → links'),
  responses: { 200: json(dashboardSchema, 'The cockpit.'), 401: unauthorized },
});
const createTab = createRoute({
  ...route('post', '/dashboard/tabs', 'Create a tab (appended at the end)'),
  request: jsonBody(createTabRequestSchema),
  responses: { 201: json(dashboardTabSchema, 'The new tab.'), 400: invalid, 401: unauthorized },
});
const updateTab = createRoute({
  ...route('patch', '/dashboard/tabs/{id}', 'Rename, recolor or change the column count of a tab'),
  request: { params: idParam, ...jsonBody(updateTabRequestSchema) },
  responses: {
    200: json(dashboardTabSchema, 'The tab.'),
    400: invalid,
    401: unauthorized,
    404: notFound,
  },
});
const deleteTab = createRoute({
  ...route('delete', '/dashboard/tabs/{id}', 'Delete a tab with its groups (bookmarks are kept)'),
  request: { params: idParam },
  responses: { 204: { description: 'Deleted.' }, 401: unauthorized, 404: notFound },
});
const createGroup = createRoute({
  ...route('post', '/dashboard/groups', 'Create a group in a tab (appended to its column)'),
  request: jsonBody(createGroupRequestSchema),
  responses: {
    201: json(dashboardGroupSchema, 'The new group.'),
    400: invalid,
    401: unauthorized,
    404: notFound,
  },
});
const updateGroup = createRoute({
  ...route('patch', '/dashboard/groups/{id}', 'Rename, recolor or move a group to another column'),
  request: { params: idParam, ...jsonBody(updateGroupRequestSchema) },
  responses: {
    200: json(dashboardGroupSchema, 'The group.'),
    400: invalid,
    401: unauthorized,
    404: notFound,
  },
});
const deleteGroup = createRoute({
  ...route('delete', '/dashboard/groups/{id}', 'Delete a group (bookmarks are kept)'),
  request: { params: idParam },
  responses: { 204: { description: 'Deleted.' }, 401: unauthorized, 404: notFound },
});
const createItem = createRoute({
  ...route('post', '/dashboard/items', 'Add a link to a group'),
  description:
    'Either references an existing bookmark (`bookmarkId`) or a URL. For a URL, an existing bookmark with the same (normalized) address is reused; otherwise a bookmark is created and its metadata fetched in the background.',
  request: jsonBody(createItemRequestSchema),
  responses: {
    201: json(dashboardItemSchema, 'The new link.'),
    400: invalid,
    401: unauthorized,
    404: notFound,
    409: jsonError('The bookmark is already in this group (CONFLICT).'),
  },
});
const updateItem = createRoute({
  ...route('patch', '/dashboard/items/{id}', 'Change the color of a link'),
  request: { params: idParam, ...jsonBody(updateItemRequestSchema) },
  responses: {
    200: json(dashboardItemSchema, 'The link.'),
    400: invalid,
    401: unauthorized,
    404: notFound,
  },
});
const deleteItem = createRoute({
  ...route(
    'delete',
    '/dashboard/items/{id}',
    'Remove a link from its group (the bookmark is kept)',
  ),
  request: { params: idParam },
  responses: { 204: { description: 'Removed.' }, 401: unauthorized, 404: notFound },
});
const fromCollections = createRoute({
  ...route('post', '/dashboard/from-collections', 'Create cockpit tabs from collections'),
  description:
    'Each collection becomes a tab, its child collections become groups (deeper levels are folded in), bookmarks become links. Collections stay unchanged.',
  request: jsonBody(fromCollectionsRequestSchema),
  responses: {
    201: json(fromCollectionsResponseSchema, 'What was created.'),
    400: invalid,
    401: unauthorized,
    404: jsonError('A collection does not exist (NOT_FOUND).'),
  },
});

function ownTab(db: DbExecutor, userId: string, id: string) {
  const tab = db
    .select()
    .from(dashboardTabs)
    .where(and(eq(dashboardTabs.id, id), eq(dashboardTabs.userId, userId)))
    .get();
  if (!tab) throw new AppError('NOT_FOUND', 'Tab not found');
  return tab;
}
function ownGroup(db: DbExecutor, userId: string, id: string) {
  const group = db
    .select()
    .from(dashboardGroups)
    .where(and(eq(dashboardGroups.id, id), eq(dashboardGroups.userId, userId)))
    .get();
  if (!group) throw new AppError('NOT_FOUND', 'Group not found');
  return group;
}
function ownItem(db: DbExecutor, userId: string, id: string) {
  const item = db
    .select()
    .from(dashboardItems)
    .where(and(eq(dashboardItems.id, id), eq(dashboardItems.userId, userId)))
    .get();
  if (!item) throw new AppError('NOT_FOUND', 'Link not found');
  return item;
}
function loadTab(db: DbExecutor, userId: string, id: string): DashboardTab {
  const tab = loadDashboard(db, userId, { tabId: id }).tabs[0];
  if (!tab) throw new AppError('NOT_FOUND', 'Tab not found');
  return tab;
}
function loadGroup(
  db: DbExecutor,
  userId: string,
  group: { id: string; tabId: string },
): DashboardGroup {
  const found = loadDashboard(db, userId, { tabId: group.tabId, groupId: group.id }).tabs[0]
    ?.groups[0];
  if (!found) throw new AppError('NOT_FOUND', 'Group not found');
  return found;
}
function loadItem(db: DbExecutor, userId: string, itemId: string) {
  const item = ownItem(db, userId, itemId);
  const group = ownGroup(db, userId, item.groupId);
  const found = loadGroup(db, userId, group).items.find((i) => i.id === itemId);
  if (!found) throw new AppError('NOT_FOUND', 'Link not found');
  return found;
}

export function dashboardRoutes() {
  const router = new OpenAPIHono<AppEnv>();

  router.openapi(getDashboard, (c) => {
    const user = requireUser(c);
    return c.json(loadDashboard(c.var.deps.db, user.id), 200);
  });

  router.openapi(createTab, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const body = c.req.valid('json');
    const id = db.transaction((tx) => {
      const row = tx
        .insert(dashboardTabs)
        .values({
          userId: user.id,
          name: body.name,
          color: body.color ?? null,
          columns: body.columns ?? 3,
          sortOrder: nextSortOrder(tx, dashboardTabs, eq(dashboardTabs.userId, user.id)),
        })
        .returning({ id: dashboardTabs.id })
        .get();
      return row.id;
    });
    return c.json(loadTab(db, user.id, id), 201);
  });

  router.openapi(updateTab, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const tab = ownTab(db, user.id, c.req.valid('param').id);
    db.update(dashboardTabs).set(c.req.valid('json')).where(eq(dashboardTabs.id, tab.id)).run();
    return c.json(loadTab(db, user.id, tab.id), 200);
  });

  router.openapi(deleteTab, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const tab = ownTab(db, user.id, c.req.valid('param').id);
    db.delete(dashboardTabs).where(eq(dashboardTabs.id, tab.id)).run();
    return c.body(null, 204);
  });

  router.openapi(createGroup, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const body = c.req.valid('json');
    const tab = ownTab(db, user.id, body.tabId);
    const column = Math.min(body.column ?? 1, tab.columns);
    const group = db.transaction((tx) =>
      tx
        .insert(dashboardGroups)
        .values({
          userId: user.id,
          tabId: tab.id,
          name: body.name,
          color: body.color ?? null,
          column,
          sortOrder: nextSortOrder(
            tx,
            dashboardGroups,
            and(eq(dashboardGroups.tabId, tab.id), eq(dashboardGroups.column, column)),
          ),
        })
        .returning()
        .get(),
    );
    return c.json(loadGroup(db, user.id, group), 201);
  });

  router.openapi(updateGroup, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const group = ownGroup(db, user.id, c.req.valid('param').id);
    const changes = c.req.valid('json');
    db.transaction((tx) => {
      const movesColumn = changes.column !== undefined && changes.column !== group.column;
      tx.update(dashboardGroups)
        .set({
          ...changes,
          // A group moved to another column goes to the end of that column.
          ...(movesColumn && changes.column !== undefined
            ? {
                sortOrder: nextSortOrder(
                  tx,
                  dashboardGroups,
                  and(
                    eq(dashboardGroups.tabId, group.tabId),
                    eq(dashboardGroups.column, changes.column),
                  ),
                ),
              }
            : {}),
        })
        .where(eq(dashboardGroups.id, group.id))
        .run();
    });
    return c.json(loadGroup(db, user.id, group), 200);
  });

  router.openapi(deleteGroup, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const group = ownGroup(db, user.id, c.req.valid('param').id);
    db.delete(dashboardGroups).where(eq(dashboardGroups.id, group.id)).run();
    return c.body(null, 204);
  });

  router.openapi(createItem, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const body = c.req.valid('json');
    const group = ownGroup(db, user.id, body.groupId);

    const { itemId, createdBookmark } = db.transaction((tx) => {
      let bookmarkId: string;
      let created = false;
      if ('bookmarkId' in body) {
        const own = tx
          .select({ id: bookmarks.id })
          .from(bookmarks)
          .where(and(eq(bookmarks.id, body.bookmarkId), eq(bookmarks.userId, user.id)))
          .get();
        if (!own) throw new AppError('NOT_FOUND', 'Bookmark not found');
        bookmarkId = own.id;
      } else {
        const normalizedUrl = normalizeUrl(body.url);
        const existing = tx
          .select({ id: bookmarks.id })
          .from(bookmarks)
          .where(
            and(
              eq(bookmarks.userId, user.id),
              eq(bookmarks.normalizedUrl, normalizedUrl),
              ne(bookmarks.status, 'trashed'),
            ),
          )
          .get();
        if (existing) {
          bookmarkId = existing.id;
        } else {
          bookmarkId = tx
            .insert(bookmarks)
            .values({
              userId: user.id,
              url: body.url,
              normalizedUrl,
              title: body.title ?? '',
              source: 'web',
              metadataState: 'pending',
            })
            .returning({ id: bookmarks.id })
            .get().id;
          enqueueJob(
            tx,
            FETCH_METADATA,
            { bookmarkId },
            { dedupeKey: `${FETCH_METADATA}:${bookmarkId}`, maxAttempts: 3 },
          );
          created = true;
        }
      }

      const duplicate = tx
        .select({ id: dashboardItems.id })
        .from(dashboardItems)
        .where(and(eq(dashboardItems.groupId, group.id), eq(dashboardItems.bookmarkId, bookmarkId)))
        .get();
      if (duplicate) throw new AppError('CONFLICT', 'The bookmark is already in this group');

      const id = tx
        .insert(dashboardItems)
        .values({
          userId: user.id,
          groupId: group.id,
          bookmarkId,
          sortOrder: nextSortOrder(tx, dashboardItems, eq(dashboardItems.groupId, group.id)),
        })
        .returning({ id: dashboardItems.id })
        .get().id;
      return { itemId: id, createdBookmark: created };
    });
    if (createdBookmark) services.worker.notify();
    return c.json(loadItem(db, user.id, itemId), 201);
  });

  router.openapi(updateItem, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const item = ownItem(db, user.id, c.req.valid('param').id);
    db.update(dashboardItems).set(c.req.valid('json')).where(eq(dashboardItems.id, item.id)).run();
    return c.json(loadItem(db, user.id, item.id), 200);
  });

  router.openapi(deleteItem, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const item = ownItem(db, user.id, c.req.valid('param').id);
    db.delete(dashboardItems).where(eq(dashboardItems.id, item.id)).run();
    return c.body(null, 204);
  });

  router.openapi(fromCollections, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const { collectionIds } = c.req.valid('json');
    const result = db.transaction((tx) => createFromCollections(tx, user.id, collectionIds));
    if (!result) throw new AppError('NOT_FOUND', 'Collection not found');
    return c.json(result, 201);
  });

  return router;
}
