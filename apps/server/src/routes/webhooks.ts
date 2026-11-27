import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import {
  createWebhookRequestSchema,
  updateWebhookRequestSchema,
  webhookDeliveryListSchema,
  webhookDeliverySchema,
  webhookListResponseSchema,
  webhookSchema,
  webhookWithSecretSchema,
} from '@hort/shared';
import { z } from 'zod';
import type { AppEnv } from '../app.js';
import { requireUser } from '../auth/require-user.js';
import {
  createWebhook,
  deleteWebhook,
  listDeliveries,
  listWebhooks,
  rotateWebhookSecret,
  sendPing,
  updateWebhook,
} from '../webhooks/service.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

const idParam = z.object({ id: z.string() });
const auth = { 401: jsonError('Not signed in (UNAUTHORIZED).') };
const notFound = { 404: jsonError('Webhook not found (NOT_FOUND).') };

const listRoute = createRoute({
  method: 'get',
  path: '/webhooks',
  tags: ['Webhooks'],
  summary: 'List webhooks',
  security,
  responses: { 200: json(webhookListResponseSchema, 'Your webhooks.'), ...auth },
});

const createWebhookRoute = createRoute({
  method: 'post',
  path: '/webhooks',
  tags: ['Webhooks'],
  summary: 'Create a webhook',
  description:
    'Hort POSTs a JSON body `{id, event, createdAt, data}` to the URL for each subscribed event (`data.bookmark` is the bookmark as `GET /bookmarks/{id}` returns it; for `bookmark.deleted` only `id`, `url` and `title`). Headers: `Hort-Event`, `Hort-Delivery` and `Hort-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>" with the secret>`. Any 2xx answer within 10 s counts; otherwise it is retried up to 6 times with growing pauses. Redirects are not followed. The secret is returned only here.',
  security,
  request: jsonBody(createWebhookRequestSchema),
  responses: {
    201: json(webhookWithSecretSchema, 'The webhook with its signing secret.'),
    400: jsonError('Invalid name, URL or events (VALIDATION_FAILED).'),
    409: jsonError('Too many webhooks (CONFLICT).'),
    ...auth,
  },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/webhooks/{id}',
  tags: ['Webhooks'],
  summary: 'Change a webhook',
  description: 'Turning it on again (`enabled: true`) also resets the failure counter.',
  security,
  request: { params: idParam, ...jsonBody(updateWebhookRequestSchema) },
  responses: {
    200: json(webhookSchema, 'The changed webhook.'),
    400: jsonError('Invalid input (VALIDATION_FAILED).'),
    ...auth,
    ...notFound,
  },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/webhooks/{id}',
  tags: ['Webhooks'],
  summary: 'Delete a webhook',
  security,
  request: { params: idParam },
  responses: { 204: { description: 'Deleted with its delivery log.' }, ...auth, ...notFound },
});

const secretRoute = createRoute({
  method: 'post',
  path: '/webhooks/{id}/secret',
  tags: ['Webhooks'],
  summary: 'Replace the signing secret',
  description: 'The old secret stops working at once.',
  security,
  request: { params: idParam },
  responses: {
    200: json(webhookWithSecretSchema, 'The webhook with its new secret.'),
    ...auth,
    ...notFound,
  },
});

const pingRoute = createRoute({
  method: 'post',
  path: '/webhooks/{id}/test',
  tags: ['Webhooks'],
  summary: 'Send a test event',
  description:
    'Queues a `ping` delivery (also to a turned-off webhook); see the deliveries for the result.',
  security,
  request: { params: idParam },
  responses: { 202: json(webhookDeliverySchema, 'The queued delivery.'), ...auth, ...notFound },
});

const deliveriesRoute = createRoute({
  method: 'get',
  path: '/webhooks/{id}/deliveries',
  tags: ['Webhooks'],
  summary: 'Recent deliveries',
  description: 'The newest 50 deliveries with status, HTTP status, error and duration.',
  security,
  request: { params: idParam },
  responses: { 200: json(webhookDeliveryListSchema, 'Newest first.'), ...auth, ...notFound },
});

export function webhookRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  router.openapi(listRoute, (c) =>
    c.json({ items: listWebhooks(c.var.deps.db, requireUser(c).id) }, 200),
  );
  router.openapi(createWebhookRoute, (c) =>
    c.json(createWebhook(c.var.deps.db, requireUser(c).id, c.req.valid('json')), 201),
  );
  router.openapi(updateRoute, (c) =>
    c.json(
      updateWebhook(c.var.deps.db, requireUser(c).id, c.req.valid('param').id, c.req.valid('json')),
      200,
    ),
  );
  router.openapi(deleteRoute, (c) => {
    deleteWebhook(c.var.deps.db, requireUser(c).id, c.req.valid('param').id);
    return c.body(null, 204);
  });
  router.openapi(secretRoute, (c) =>
    c.json(rotateWebhookSecret(c.var.deps.db, requireUser(c).id, c.req.valid('param').id), 200),
  );
  router.openapi(pingRoute, (c) => {
    const delivery = sendPing(c.var.deps.db, requireUser(c).id, c.req.valid('param').id);
    c.var.deps.services.worker.notify();
    return c.json(delivery, 202);
  });
  router.openapi(deliveriesRoute, (c) =>
    c.json(
      { items: listDeliveries(c.var.deps.db, requireUser(c).id, c.req.valid('param').id) },
      200,
    ),
  );
  return router;
}
