import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  API_TOKEN_PREFIX,
  apiTokenListResponseSchema,
  createApiTokenRequestSchema,
  createApiTokenResponseSchema,
} from '@hort/shared';
import type { AppEnv } from '../app.js';
import { createApiToken, listApiTokens, revokeApiToken, toApiToken } from '../auth/api-tokens.js';
import { requireUser } from '../auth/require-user.js';
import { AppError } from '../errors.js';
import { json, jsonBody, jsonError, sessionSecurity } from './openapi.js';

const forbidden = jsonError('Called with an API token; tokens need a real sign-in (FORBIDDEN).');

const listTokensRoute = createRoute({
  method: 'get',
  path: '/tokens',
  tags: ['Account'],
  summary: 'Your API tokens',
  security: sessionSecurity,
  responses: {
    200: json(apiTokenListResponseSchema, 'Tokens, oldest first. The token values are not shown.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    403: forbidden,
  },
});

const createTokenRoute = createRoute({
  method: 'post',
  path: '/tokens',
  tags: ['Account'],
  summary: 'Create an API token',
  description:
    'Returns the token **once**; only a hash is stored. Send it as `Authorization: Bearer <token>`. Scope `read` allows only GET requests, `write` everything except account and token management.',
  security: sessionSecurity,
  request: jsonBody(createApiTokenRequestSchema),
  responses: {
    201: json(createApiTokenResponseSchema, 'The new token, including its value.'),
    400: jsonError('Invalid request (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    403: forbidden,
  },
});

const revokeTokenRoute = createRoute({
  method: 'delete',
  path: '/tokens/{id}',
  tags: ['Account'],
  summary: 'Revoke an API token',
  security: sessionSecurity,
  request: {
    params: z.object({
      id: z
        .string()
        .min(1)
        .openapi({ param: { name: 'id', in: 'path' } }),
    }),
  },
  responses: {
    204: { description: 'Revoked; the token stops working immediately.' },
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    403: forbidden,
    404: jsonError('No such token (NOT_FOUND).'),
  },
});

export function tokenRoutes() {
  const router = new OpenAPIHono<AppEnv>();

  router.openAPIRegistry.registerComponent('securitySchemes', 'bearer', {
    type: 'http',
    scheme: 'bearer',
    description: `API token (\`${API_TOKEN_PREFIX}…\`) created under Settings or with \`POST /tokens\`.`,
  });

  router.openapi(listTokensRoute, (c) => {
    const user = requireUser(c);
    return c.json({ items: listApiTokens(c.var.deps.db, user.id).map(toApiToken) }, 200);
  });

  router.openapi(createTokenRoute, (c) => {
    const user = requireUser(c);
    const { row, token } = createApiToken(c.var.deps.db, user.id, c.req.valid('json'));
    return c.json({ ...toApiToken(row), token }, 201);
  });

  router.openapi(revokeTokenRoute, (c) => {
    const user = requireUser(c);
    if (!revokeApiToken(c.var.deps.db, user.id, c.req.valid('param').id)) {
      throw new AppError('NOT_FOUND', 'Token not found');
    }
    return c.body(null, 204);
  });

  return router;
}
