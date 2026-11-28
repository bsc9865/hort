import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { and, eq, rules, sql } from '@hort/db';
import {
  createRuleRequestSchema,
  RULES_MAX,
  ruleListSchema,
  ruleRunResponseSchema,
  ruleSchema,
  updateRuleRequestSchema,
} from '@hort/shared';
import { z } from 'zod';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import { AppError } from '../errors.js';
import { assertActionTargets, listRules, ownRule, runRule, toApiRule } from '../rules/engine.js';
import { emitBookmarkEvent } from '../webhooks/service.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

const tags = ['Rules'];
const idParam = z.object({ id: z.string() });
const auth = { 401: jsonError('Not signed in (UNAUTHORIZED).') };
const notFound = { 404: jsonError('Rule not found (NOT_FOUND).') };

const listRoute = createRoute({
  method: 'get',
  path: '/rules',
  tags,
  summary: 'List rules',
  security,
  responses: { 200: json(ruleListSchema, 'Your rules in creation order.'), ...auth },
});

const createRuleRoute = createRoute({
  method: 'post',
  path: '/rules',
  tags,
  summary: 'Create a rule',
  description:
    'A rule applies its actions to bookmarks matching `query` (search language, docs/search.md; the trash is never matched). `onSave`: new bookmarks, once their title and description are loaded (imports excluded). `onSchedule`: once a day over the whole library, first 24 hours after it is switched on. Only what is not already so is changed. To test the condition, search with `GET /bookmarks?q=`.',
  security,
  request: jsonBody(createRuleRequestSchema),
  responses: {
    201: json(ruleSchema, 'The new rule.'),
    400: jsonError('Invalid input or unknown collection/group (VALIDATION_FAILED).'),
    409: jsonError(`More than ${String(RULES_MAX)} rules (CONFLICT).`),
    ...auth,
  },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/rules/{id}',
  tags,
  summary: 'Change a rule',
  security,
  request: { params: idParam, ...jsonBody(updateRuleRequestSchema) },
  responses: {
    200: json(ruleSchema, 'The changed rule.'),
    400: jsonError('Invalid input or unknown collection/group (VALIDATION_FAILED).'),
    ...auth,
    ...notFound,
  },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/rules/{id}',
  tags,
  summary: 'Delete a rule',
  description: 'Changes the rule already made stay.',
  security,
  request: { params: idParam },
  responses: { 204: { description: 'Deleted.' }, ...auth, ...notFound },
});

const runRoute = createRoute({
  method: 'post',
  path: '/rules/{id}/run',
  tags,
  summary: 'Apply a rule to the whole library now',
  description:
    'Also for disabled rules and bookmarks from imports. The run can be undone for 30 days with `POST /bookmarks/bulk/{operationId}/undo` (queued page archives stay).',
  security,
  request: { params: idParam },
  responses: {
    200: json(ruleRunResponseSchema, 'Number of changed bookmarks and the undo handle.'),
    ...auth,
    ...notFound,
  },
});

export function ruleRoutes() {
  const router = new OpenAPIHono<AppEnv>();

  router.openapi(listRoute, (c) => {
    const user = requireUser(c);
    return c.json({ items: listRules(c.var.deps.db, user.id).map(toApiRule) }, 200);
  });

  router.openapi(createRuleRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const body = c.req.valid('json');
    const row = db.transaction((tx) => {
      const existing = tx
        .select({ n: sql<number>`count(*)` })
        .from(rules)
        .where(eq(rules.userId, user.id))
        .get();
      if ((existing?.n ?? 0) >= RULES_MAX) throw new AppError('CONFLICT', 'Too many rules');
      assertActionTargets(tx, user.id, body.actions);
      return tx
        .insert(rules)
        .values({
          userId: user.id,
          name: body.name,
          query: body.query,
          onSave: body.onSave,
          onSchedule: body.onSchedule,
          enabled: body.enabled,
          actions: body.actions,
          // The first daily run comes a day later; "run now" applies it at once.
          lastScheduledAt: new Date(),
        })
        .returning()
        .get();
    });
    return c.json(toApiRule(row), 201);
  });

  router.openapi(updateRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const { id } = c.req.valid('param');
    const changes = c.req.valid('json');
    const row = db.transaction((tx) => {
      const current = ownRule(tx, user.id, id);
      if (changes.actions) assertActionTargets(tx, user.id, changes.actions);
      const switchedOn =
        (changes.onSchedule === true && !current.onSchedule) ||
        (changes.enabled === true && !current.enabled);
      return tx
        .update(rules)
        .set({ ...changes, ...(switchedOn ? { lastScheduledAt: new Date() } : {}) })
        .where(and(eq(rules.id, id), eq(rules.userId, user.id)))
        .returning()
        .get();
    });
    return c.json(toApiRule(row), 200);
  });

  router.openapi(deleteRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const { id } = c.req.valid('param');
    ownRule(db, user.id, id);
    db.delete(rules)
      .where(and(eq(rules.id, id), eq(rules.userId, user.id)))
      .run();
    return c.body(null, 204);
  });

  router.openapi(runRoute, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const rule = ownRule(db, user.id, c.req.valid('param').id);
    const result = runRule(db, user.id, rule, undefined, {
      archiveAvailable: services.archive.available,
      record: true,
    });
    if (result.affected > 0) emitBookmarkEvent(db, user.id, 'bookmark.updated', result.affectedIds);
    if (result.archiveQueued) services.worker.notify();
    return c.json({ affected: result.affected, operationId: result.operationId }, 200);
  });

  return router;
}
