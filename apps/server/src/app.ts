import type { HttpBindings } from '@hono/node-server';
import { OpenAPIHono, type Hook } from '@hono/zod-openapi';
import type { ApiTokenRow, Db, SessionRow, UserRow } from '@hort/db';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { originCheck, sessionMiddleware } from './auth/middleware.js';
import type { Config } from './config.js';
import { AppError, codeForStatus, errorBody, issuesFromZod } from './errors.js';
import type { Logger } from './logger.js';
import { SVG_CSP, assetRoutes } from './routes/assets.js';
import { bookmarkRoutes } from './routes/bookmarks.js';
import { exportRoutes } from './routes/export.js';
import { importRoutes } from './routes/imports.js';
import { collectionRoutes } from './routes/collections.js';
import { dashboardRoutes } from './routes/dashboard.js';
import type { Services } from './services.js';
import { authRoutes } from './routes/auth.js';
import { healthRoutes } from './routes/health.js';
import { settingsRoutes } from './routes/settings.js';
import { tagRoutes } from './routes/tags.js';
import { publicShareRoutes } from './routes/public-shares.js';
import { shareRoutes } from './routes/shares.js';
import { tokenRoutes } from './routes/tokens.js';
import { trashRoutes } from './routes/trash.js';
import { linkCheckRoutes } from './routes/link-checks.js';
import { SNAPSHOT_CSP, archiveRoutes } from './routes/archive.js';
import { highlightRoutes } from './routes/highlights.js';
import { twoFactorRoutes } from './routes/two-factor.js';
import { adminBackupRoutes } from './routes/admin-backup.js';
import { aiRoutes } from './routes/ai.js';
import { usageRoutes } from './routes/usage.js';
import { mcpRoutes } from './routes/mcp.js';
import { watchRoutes } from './routes/watch.js';
import { feedRoutes } from './routes/feeds.js';
import { fileCsp, uploadRoutes } from './routes/uploads.js';
import { mailRoutes } from './routes/mail.js';
import { opdsRoutes } from './opds/routes.js';
import { floccusRoutes } from './floccus/routes.js';
import { ruleRoutes } from './routes/rules.js';
import { webhookRoutes } from './routes/webhooks.js';
import { adminUserRoutes } from './routes/admin-users.js';
import { sharingRoutes } from './routes/sharing.js';
import type { MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { except } from 'hono/combine';
import { oidcRoutes } from './routes/oidc.js';
import { appGrantRoutes } from './routes/app-grants.js';
import { syncRoutes } from './routes/sync.js';
import { idempotency } from './sync/idempotency.js';
import { adminSharingRoutes } from './routes/admin-sharing.js';
import { userBackupRoutes } from './routes/user-backup.js';
import { subscriptionRoutes } from './routes/subscriptions.js';
import { mountWebApp } from './static.js';

export interface AppDeps {
  config: Config;
  db: Db;
  version: string;
  logger: Logger;
  services: Services;
}

export interface AppEnv {
  Bindings: HttpBindings;
  Variables: {
    deps: AppDeps;
    /** Signed-in user, or `null`. Set by sessionMiddleware. */
    user: UserRow | null;
    session: SessionRow | null;
    /** The API token of a token request, or `null`. */
    apiToken: ApiTokenRow | null;
  };
}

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

/** Largest JSON (or other) request body outside uploads and imports. */
export const REQUEST_BODY_MAX = 4 * 1024 * 1024;
const requestBodyLimit: MiddlewareHandler<AppEnv> = bodyLimit({
  maxSize: REQUEST_BODY_MAX,
  onError: () => {
    throw new AppError('REQUEST_TOO_LARGE', 'Request too large');
  },
});

export function createApp(deps: AppDeps) {
  const { version, logger } = deps;
  const app = createRouter();
  const api = createRouter();

  app.use('*', async (c, next) => {
    c.set('deps', deps);
    await next();
  });
  // Registered before secureHeaders so it runs last and can tighten the CSP for SVG assets.
  // Public shares (page and API): not for search engines, and the secret link must not leak to
  // the linked sites via Referer. Registered before secureHeaders so it runs last.
  app.use('*', async (c, next) => {
    await next();
    if (c.req.path.startsWith('/s/') || c.req.path.startsWith('/api/public/')) {
      c.res.headers.set('X-Robots-Tag', 'noindex, nofollow');
      c.res.headers.set('Referrer-Policy', 'no-referrer');
    }
  });
  // Also covers favicons of public shares (/api/public/shares/…/assets/…).
  app.use('/api/*', async (c, next) => {
    await next();
    // Archived pages: sandboxed, and only framable by Hort's own archive page.
    if (/^\/api\/snapshots\/[^/]+\/content$/.test(c.req.path) && c.res.ok) {
      c.res.headers.set('Content-Security-Policy', SNAPSHOT_CSP);
      c.res.headers.set('X-Frame-Options', 'SAMEORIGIN');
      c.res.headers.set('Cross-Origin-Resource-Policy', 'same-origin');
    }
    if (c.res.headers.get('content-type') === 'image/svg+xml') {
      c.res.headers.set('Content-Security-Policy', SVG_CSP);
    }
    // Uploaded files (ADR 0060): sandboxed; PDFs keep the browser's viewer working.
    if (/^\/api\/bookmarks\/[^/]+\/file$/.test(c.req.path) && c.res.ok) {
      c.res.headers.set('Content-Security-Policy', fileCsp(c.res.headers.get('content-type')));
    }
  });
  // Strict CSP: the web app loads nothing from third parties (privacy principle).
  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
      referrerPolicy: 'same-origin',
      crossOriginEmbedderPolicy: false,
    }),
  );
  // Request bodies are read into memory: cap them before any route parses one. Uploads,
  // imports and the Floccus file have their own (larger) limits.
  app.use('*', except(['/api/uploads', '/api/imports', '/dav/*'], requestBodyLimit));
  api.use('*', originCheck, sessionMiddleware, idempotency);

  api.route('/', healthRoutes(version));
  api.route('/', adminSharingRoutes());
  api.route('/', userBackupRoutes());
  api.route('/', subscriptionRoutes());
  api.route('/', oidcRoutes());
  api.route('/', appGrantRoutes());
  api.route('/', authRoutes());
  api.route('/', bookmarkRoutes());
  api.route('/', assetRoutes());
  api.route('/', importRoutes());
  api.route('/', exportRoutes());
  api.route('/', dashboardRoutes());
  api.route('/', collectionRoutes());
  api.route('/', tagRoutes());
  api.route('/', trashRoutes());
  api.route('/', linkCheckRoutes());
  api.route('/', archiveRoutes());
  api.route('/', highlightRoutes());
  api.route('/', twoFactorRoutes());
  api.route('/', adminBackupRoutes());
  api.route('/', webhookRoutes());
  api.route('/', ruleRoutes());
  api.route('/', aiRoutes());
  api.route('/', usageRoutes());
  api.route('/', watchRoutes());
  api.route('/', feedRoutes());
  api.route('/', syncRoutes());
  api.route('/', mailRoutes());
  api.route('/', uploadRoutes(deps.config.uploadMaxBytes));
  // Tool calls re-enter the whole app, so every API middleware applies to them as well.
  api.route(
    '/',
    mcpRoutes((path, init) => Promise.resolve(app.request(`/api${path}`, init))),
  );
  api.route('/', adminUserRoutes());
  api.route('/', sharingRoutes());
  api.route('/', settingsRoutes());
  api.route('/', tokenRoutes());
  api.route('/', shareRoutes());
  api.route('/', publicShareRoutes());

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
  // Floccus syncs over WebDAV (ADR 0069), outside the cookie-based API.
  app.route('/dav', floccusRoutes());
  // E-reader apps browse the catalog with Basic auth (ADR 0103), also outside the API.
  app.route('/opds', opdsRoutes());

  if (mountWebApp(app, deps.config.webDir)) {
    logger.info('Serving web app', { dir: deps.config.webDir });
  }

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
