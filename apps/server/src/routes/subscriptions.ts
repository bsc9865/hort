import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  createSubscriptionSchema,
  subscriptionListSchema,
  subscriptionSchema,
  updateSubscriptionSchema,
} from '@hort/shared';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import { enqueueFeedCheck } from '../subscriptions/job.js';
import {
  createSubscription,
  deleteSubscription,
  listSubscriptions,
  updateSubscription,
} from '../subscriptions/service.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

const tags = ['Subscriptions'];
const idParam = z.object({
  id: z
    .string()
    .min(1)
    .openapi({ param: { name: 'id', in: 'path' } }),
});
const common = {
  401: jsonError('Not signed in (UNAUTHORIZED).'),
  404: jsonError('No such subscription (NOT_FOUND).'),
};

const listRoute = createRoute({
  method: 'get',
  path: '/subscriptions',
  tags,
  summary: 'Your subscribed feeds',
  description:
    'RSS and Atom feeds whose new entries become bookmarks, checked about hourly (ADR 0094).',
  security,
  responses: { 200: json(subscriptionListSchema, 'The subscriptions.'), 401: common[401] },
});

const createRouteDef = createRoute({
  method: 'post',
  path: '/subscriptions',
  tags,
  summary: 'Subscribe to a feed',
  description:
    'Checks that the address is an RSS or Atom feed, then saves its newest five entries; later checks save every new entry. Addresses in private networks only work if the administrator allows them.',
  security,
  request: jsonBody(createSubscriptionSchema),
  responses: {
    201: json(subscriptionSchema, 'The new subscription.'),
    400: jsonError(
      'Not a feed, unreachable, already followed or an unknown collection (VALIDATION_FAILED).',
    ),
    401: common[401],
  },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/subscriptions/{id}',
  tags,
  summary: 'Change where new entries go, their tags, or pause',
  security,
  request: { params: idParam, ...jsonBody(updateSubscriptionSchema) },
  responses: {
    200: json(subscriptionSchema, 'The subscription.'),
    400: jsonError('Unknown collection (VALIDATION_FAILED).'),
    ...common,
  },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/subscriptions/{id}',
  tags,
  summary: 'Unsubscribe',
  description: 'The bookmarks saved from the feed stay.',
  security,
  request: { params: idParam },
  responses: { 204: { description: 'Unsubscribed.' }, ...common },
});

const checkRoute = createRoute({
  method: 'post',
  path: '/subscriptions/{id}/check',
  tags,
  summary: 'Check a feed now',
  security,
  request: { params: idParam },
  responses: {
    202: json(z.object({ queued: z.boolean() }), 'Queued (false: one is already waiting).'),
    ...common,
  },
});

export function subscriptionRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  router.openapi(listRoute, (c) => {
    const user = requireUser(c);
    return c.json({ items: listSubscriptions(c.var.deps.db, user.id) }, 200);
  });
  router.openapi(createRouteDef, async (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const created = await createSubscription(
      {
        db,
        archiveAvailable: services.archive.available,
        isAllowedAddress: services.fetchPolicy.isAllowedAddress,
      },
      user.id,
      c.req.valid('json'),
    );
    services.worker.notify();
    return c.json(created, 201);
  });
  router.openapi(updateRoute, (c) => {
    const user = requireUser(c);
    return c.json(
      updateSubscription(c.var.deps.db, user.id, c.req.valid('param').id, c.req.valid('json')),
      200,
    );
  });
  router.openapi(deleteRoute, (c) => {
    const user = requireUser(c);
    deleteSubscription(c.var.deps.db, user.id, c.req.valid('param').id);
    return c.body(null, 204);
  });
  router.openapi(checkRoute, (c) => {
    const user = requireUser(c);
    const { db, services } = c.var.deps;
    const { id } = c.req.valid('param');
    // Ownership first: 404 for someone else's subscription.
    updateSubscription(db, user.id, id, {});
    const queued = enqueueFeedCheck(db, id);
    services.worker.notify();
    return c.json({ queued }, 202);
  });
  return router;
}
