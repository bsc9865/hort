import { embed, AiProviderError } from '@hort/ai';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import {
  aiSettingsSchema,
  aiStatusSchema,
  aiTestResultSchema,
  updateAiSettingsSchema,
} from '@hort/shared';
import type { AppEnv } from '../app.js';
import { enqueueAiIndex } from '../ai/job.js';
import { indexCounts } from '../ai/semantic.js';
import {
  activeProvider,
  loadAiSettings,
  offeredFeatures,
  providerPost,
  saveAiSettings,
  toApiAiSettings,
  userFeatures,
} from '../ai/settings.js';
import { requireAdminSession } from '../auth/require-admin.js';
import { requireUser } from '../auth/require-user.js';
import { AppError } from '../errors.js';
import { json, jsonBody, jsonError, security } from './openapi.js';

const adminErrors = {
  401: jsonError('Not signed in (UNAUTHORIZED).'),
  403: jsonError('Only administrators, only with a browser session (FORBIDDEN).'),
  409: jsonError('AI is turned off on this server (AI_DISABLED) (CONFLICT).'),
};

const statusRoute = createRoute({
  method: 'get',
  path: '/ai/status',
  tags: ['AI'],
  summary: 'Which AI features you can use',
  description:
    'All features are off unless the admin set up a model server; `disabledByServer` means AI is switched off for good on this server and no AI interface should be shown.',
  security,
  responses: {
    200: json(aiStatusSchema, 'Availability, your features, index progress.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
  },
});

const settingsRoute = createRoute({
  method: 'get',
  path: '/admin/ai',
  tags: ['Administration'],
  summary: 'AI settings of the instance',
  description: 'The API key is never returned, only whether it is set.',
  security,
  responses: { 200: json(aiSettingsSchema, 'The settings.'), ...adminErrors },
});

const updateRoute = createRoute({
  method: 'put',
  path: '/admin/ai',
  tags: ['Administration'],
  summary: 'Change the AI settings',
  description:
    'Omitted `apiKey` keeps the stored key, an empty string removes it. Private network addresses are allowed for the model server (it is often Ollama on the local network). Switching semantic search on starts indexing in the background.',
  security,
  request: jsonBody(updateAiSettingsSchema),
  responses: {
    200: json(aiSettingsSchema, 'The new settings.'),
    400: jsonError('Invalid input, or address/models missing to switch on (VALIDATION_FAILED).'),
    ...adminErrors,
  },
});

const testRoute = createRoute({
  method: 'post',
  path: '/admin/ai/test',
  tags: ['Administration'],
  summary: 'Test the model server',
  description: 'Asks the saved embedding model for one embedding (also when AI is switched off).',
  security,
  responses: { 200: json(aiTestResultSchema, 'Whether it worked, and why not.'), ...adminErrors },
});

export function aiRoutes() {
  const router = new OpenAPIHono<AppEnv>();

  router.openapi(statusRoute, (c) => {
    const user = requireUser(c);
    const { db, config } = c.var.deps;
    const provider = activeProvider(db, config);
    const features = userFeatures(db, config, user);
    return c.json(
      {
        disabledByServer: config.aiDisabled,
        available: provider !== null,
        features,
        offered: offeredFeatures(db, config),
        index: indexCounts(
          db,
          user.id,
          features.semanticSearch ? (provider?.embeddingModel ?? null) : null,
        ),
      },
      200,
    );
  });

  router.openapi(settingsRoute, (c) => {
    requireAdminSession(c);
    if (c.var.deps.config.aiDisabled)
      throw new AppError('CONFLICT', 'AI is disabled on this server');
    return c.json(toApiAiSettings(loadAiSettings(c.var.deps.db)), 200);
  });

  router.openapi(updateRoute, (c) => {
    requireAdminSession(c);
    const { db, config, services } = c.var.deps;
    if (config.aiDisabled) throw new AppError('CONFLICT', 'AI is disabled on this server');
    const saved = saveAiSettings(db, c.req.valid('json'));
    if (enqueueAiIndex(db, config)) services.worker.notify();
    return c.json(toApiAiSettings(saved), 200);
  });

  router.openapi(testRoute, async (c) => {
    requireAdminSession(c);
    const { db, config } = c.var.deps;
    if (config.aiDisabled) throw new AppError('CONFLICT', 'AI is disabled on this server');
    const settings = loadAiSettings(db);
    const started = Date.now();
    try {
      if (settings.baseUrl === '') throw new AiProviderError('No address set');
      const [vector] = await embed(settings, providerPost(30_000), ['Hort connection test']);
      return c.json(
        {
          ok: true,
          dimensions: vector?.length ?? null,
          error: null,
          durationMs: Date.now() - started,
        },
        200,
      );
    } catch (error) {
      if (!(error instanceof AiProviderError)) throw error;
      return c.json(
        { ok: false, dimensions: null, error: error.message, durationMs: Date.now() - started },
        200,
      );
    }
  });

  return router;
}
