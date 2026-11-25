import { OpenAPIHono, type Hook } from '@hono/zod-openapi';
import type { Db } from '@hort/db';
import { HTTPException } from 'hono/http-exception';
import type { Config } from './config.js';
import { AppError, codeForStatus, errorBody, issuesFromZod } from './errors.js';
import type { Logger } from './logger.js';
import { healthRoutes } from './routes/health.js';

export interface AppDeps {
  config: Config;
  db: Db;
  version: string;
  logger: Logger;
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- extended with Variables in later steps (session user).
export interface AppEnv {}

/** Turns request validation failures into a `VALIDATION_FAILED` ApiError response. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Hook is generic over every route's input/output; the handler only reads `result`.
const validationHook: Hook<any, AppEnv, any, any> = (result, c) => {
  if (!result.success) {
    return c.json(
      errorBody('VALIDATION_FAILED', 'Request validation failed', issuesFromZod(result.error)),
      400,
    );
  }
  return undefined;
};

export function createRouter() {
  return new OpenAPIHono<AppEnv>({ defaultHook: validationHook });
}

export function createApp({ version, logger }: AppDeps) {
  const app = createRouter();
  const api = createRouter();

  api.route('/', healthRoutes(version));

  api.doc31('/openapi.json', {
    openapi: '3.1.0',
    info: {
      title: 'Hort API',
      version,
      description: 'REST API of Hort, the self-hostable bookmark manager.',
      license: { name: 'AGPL-3.0-only', url: 'https://www.gnu.org/licenses/agpl-3.0.html' },
    },
    servers: [{ url: '/api' }],
  });

  app.route('/api', api);

  app.notFound((c) =>
    c.json(errorBody('NOT_FOUND', `No route for ${c.req.method} ${c.req.path}`), 404),
  );

  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json(errorBody(err.code, err.message, err.issues), err.status);
    }
    if (err instanceof HTTPException) {
      const code = codeForStatus(err.status);
      return c.json(errorBody(code, err.message || code), err.status);
    }
    logger.error('Unhandled error', {
      method: c.req.method,
      path: c.req.path,
      error: err.stack ?? String(err),
    });
    return c.json(errorBody('INTERNAL', 'Internal server error'), 500);
  });

  return app;
}

export type App = ReturnType<typeof createApp>;
