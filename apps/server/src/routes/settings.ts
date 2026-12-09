import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { eq, users } from '@hort/db';
import {
  localeSchema,
  parseUserSettings,
  updateUserSettingsSchema,
  userSettingsSchema,
} from '@hort/shared';
import type { AppEnv } from '../app.js';
import { enqueueAiIndex } from '../ai/job.js';
import { requireUser } from '../auth/require-user.js';
import { queueWaybackCatchUp } from '../wayback/service.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

const getSettingsRoute = createRoute({
  method: 'get',
  path: '/settings',
  tags: ['Account'],
  summary: 'Your settings',
  security,
  responses: {
    200: json(userSettingsSchema, 'Settings, with defaults for anything not set.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const updateSettingsRoute = createRoute({
  method: 'patch',
  path: '/settings',
  tags: ['Account'],
  summary: 'Change your settings',
  description:
    '`trashRetentionDays`: bookmarks in the trash are deleted for good after this many days (0 = never).',
  security,
  request: jsonBody(updateUserSettingsSchema),
  responses: {
    200: json(userSettingsSchema, 'The updated settings.'),
    400: jsonError('Invalid settings (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const customCssRoute = createRoute({
  method: 'get',
  path: '/settings/custom.css',
  tags: ['Account'],
  summary: 'Your own CSS as a stylesheet',
  description:
    'The `customCss` setting served as `text/css`, so the web app can load it under its strict Content Security Policy (styles from the own origin only; images and fonts from elsewhere stay blocked). Empty when not set (ADR 0059).',
  security,
  responses: {
    200: { description: 'The stylesheet.', content: { 'text/css': { schema: z.string() } } },
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const localeRoute = createRoute({
  method: 'put',
  path: '/settings/locale',
  tags: ['Account'],
  summary: 'Change your language',
  description:
    'The language of the interface after signing in, of e-mails, exports and AI answers. The web app also remembers it in the browser.',
  security,
  request: jsonBody(z.object({ locale: localeSchema })),
  responses: {
    200: json(z.object({ locale: localeSchema }), 'The language.'),
    400: jsonError('Not a supported language (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

export function settingsRoutes() {
  const router = new OpenAPIHono<AppEnv>();
  const stored = (c: Parameters<typeof requireUser>[0], userId: string) =>
    c.var.deps.db.select({ settings: users.settings }).from(users).where(eq(users.id, userId)).get()
      ?.settings ?? {};

  router.openapi(getSettingsRoute, (c) => {
    const user = requireUser(c);
    return c.json(parseUserSettings(stored(c, user.id)), 200);
  });

  router.openapi(customCssRoute, (c) => {
    const user = requireUser(c);
    const css = parseUserSettings(stored(c, user.id)).customCss;
    return c.body(css, 200, {
      'Content-Type': 'text/css; charset=utf-8',
      // The URL carries a content hash; a change loads a new URL.
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
  });

  router.openapi(localeRoute, (c) => {
    const user = requireUser(c);
    const { locale } = c.req.valid('json');
    c.var.deps.db.update(users).set({ locale }).where(eq(users.id, user.id)).run();
    return c.json({ locale }, 200);
  });

  router.openapi(updateSettingsRoute, (c) => {
    const user = requireUser(c);
    const { db } = c.var.deps;
    const changes = c.req.valid('json');
    const result = db.transaction((tx) => {
      const current = tx
        .select({ settings: users.settings })
        .from(users)
        .where(eq(users.id, user.id))
        .get()?.settings;
      // Keep keys this version does not know (written by a newer version or an import).
      const merged = {
        ...current,
        ...Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)),
      };
      tx.update(users).set({ settings: merged }).where(eq(users.id, user.id)).run();
      return merged;
    });
    // Opting in to Wayback lookups covers the broken links found so far (ADR 0061).
    if (changes.waybackLookup === true && queueWaybackCatchUp(db, user.id) > 0) {
      c.var.deps.services.worker.notify();
    }
    // Turning semantic search on indexes this person's bookmarks (ADR 0047).
    if (changes.aiSemanticSearch === true && enqueueAiIndex(db, c.var.deps.config)) {
      c.var.deps.services.worker.notify();
    }
    return c.json(parseUserSettings(result), 200);
  });
  return router;
}
