import { embed, AiProviderError } from '@hort/ai';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { and, bookmarks, eq, type Db } from '@hort/db';
import {
  aiSettingsSchema,
  aiStatusSchema,
  aiTestRequestSchema,
  aiTestResultSchema,
  type AiTestRequest,
  askRequestSchema,
  askResponseSchema,
  organizeResponseSchema,
  bookmarkSchema,
  bookmarkSummarySchema,
  tagSuggestionDecisionSchema,
  updateAiSettingsSchema,
} from '@hort/shared';
import type { AppEnv } from '../app.js';
import { CHAT_TIMEOUT_MS, enqueueAiIndex } from '../ai/job.js';
import { indexCounts } from '../ai/semantic.js';
import { askLibrary, organizeProposals, summarizeBookmark } from '../ai/answers.js';
import { decideTagSuggestions, generateTagSuggestions } from '../ai/tags.js';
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
import { loadRelations } from '../bookmarks/relations.js';
import { toApiBookmark } from '../bookmarks/serialize.js';
import { AppError } from '../errors.js';
import { emitBookmarkEvent } from '../webhooks/service.js';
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
  description:
    'Asks the embedding model for one embedding (also when AI is switched off). The body may carry the settings typed in the form; omitted fields (and an omitted API key) use the saved ones.',
  security,
  request: {
    body: { required: false, content: { 'application/json': { schema: aiTestRequestSchema } } },
  },
  responses: { 200: json(aiTestResultSchema, 'Whether it worked, and why not.'), ...adminErrors },
});

const idParam = z.object({
  id: z
    .string()
    .min(1)
    .openapi({ param: { name: 'id', in: 'path' } }),
});

const suggestRoute = createRoute({
  method: 'post',
  path: '/bookmarks/{id}/tag-suggestions',
  tags: ['AI'],
  summary: 'Suggest tags now',
  description:
    'Asks the chat model for tags of this bookmark and returns the bookmark with the new `suggestedTags` (they replace earlier open suggestions). New bookmarks get suggestions in the background anyway; this is for older ones or to ask again. Waits for the model (up to two minutes).',
  security,
  request: { params: idParam },
  responses: {
    200: json(bookmarkSchema, 'The bookmark with its suggestions.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark (NOT_FOUND).'),
    409: jsonError('Tag suggestions are not available or turned off (AI_UNAVAILABLE).'),
    502: jsonError('The model server failed (AI_PROVIDER_FAILED).'),
  },
});

const decideRoute = createRoute({
  method: 'post',
  path: '/bookmarks/{id}/tag-suggestions/decision',
  tags: ['AI'],
  summary: 'Accept or reject suggested tags',
  description:
    'Accepted names become normal tags (marked as AI-suggested in the export); rejected ones are not suggested again for this bookmark. Works also after AI was switched off.',
  security,
  request: { params: idParam, ...jsonBody(tagSuggestionDecisionSchema) },
  responses: {
    200: json(bookmarkSchema, 'The updated bookmark.'),
    400: jsonError('Invalid input (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark (NOT_FOUND).'),
  },
});

const summaryRoute = createRoute({
  method: 'post',
  path: '/bookmarks/{id}/summary',
  tags: ['AI'],
  summary: 'Summarize the archived page',
  description:
    'Asks the chat model for 3–5 sentences about the archived reader text of this bookmark, in your language, and stores them as `summary` (asking again replaces it). Waits for the model (up to two minutes). ADR 0063.',
  security,
  request: { params: idParam },
  responses: {
    200: json(bookmarkSummarySchema, 'The new summary.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    404: jsonError('No such bookmark (NOT_FOUND).'),
    409: jsonError('Not available (AI_UNAVAILABLE) or no archived text yet (CONFLICT).'),
    502: jsonError('The model server failed (AI_PROVIDER_FAILED).'),
  },
});

const askRoute = createRoute({
  method: 'post',
  path: '/ai/ask',
  tags: ['AI'],
  summary: 'Ask your library',
  description:
    'Answers a question from your own bookmarks only: the best matching bookmarks (by meaning when semantic search is on, and by words) are given to the chat model, which cites them as [1], [2] … `sources` lists the cited ones. Pass earlier turns in `history`. ADR 0063.',
  security,
  request: jsonBody(askRequestSchema),
  responses: {
    200: json(askResponseSchema, 'The answer and its sources.'),
    400: jsonError('Invalid input (VALIDATION_FAILED).'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    409: jsonError('Not available or turned off (AI_UNAVAILABLE).'),
    502: jsonError('The model server failed (AI_PROVIDER_FAILED).'),
  },
});

const organizeRoute = createRoute({
  method: 'post',
  path: '/ai/organize',
  tags: ['AI'],
  summary: 'Proposals to sort bookmarks into collections',
  description:
    'Shows the chat model up to 60 of your bookmarks that are in no collection, with your collection paths, and returns where each could go: an existing collection or a new one. Nothing is changed; apply the ones you want with the bulk endpoint (ADR 0064).',
  security,
  responses: {
    200: json(organizeResponseSchema, 'The proposals.'),
    401: jsonError('Not signed in (UNAUTHORIZED).'),
    409: jsonError('Not available or turned off (AI_UNAVAILABLE).'),
    502: jsonError('The model server failed (AI_PROVIDER_FAILED).'),
  },
});

function ownBookmark(db: Db, userId: string, id: string) {
  const row = db
    .select()
    .from(bookmarks)
    .where(and(eq(bookmarks.id, id), eq(bookmarks.userId, userId)))
    .get();
  if (!row) throw new AppError('NOT_FOUND', 'Bookmark not found');
  return row;
}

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
    // What the form shows right now, not only what was saved.
    const draft: AiTestRequest = c.req.valid('json');
    const saved = loadAiSettings(db);
    const settings = {
      ...saved,
      provider: draft.provider ?? saved.provider,
      baseUrl: draft.baseUrl ?? saved.baseUrl,
      embeddingModel: draft.embeddingModel ?? saved.embeddingModel,
      apiKey: draft.apiKey ?? saved.apiKey,
    };
    const started = Date.now();
    if (settings.baseUrl === '') {
      return c.json(
        { ok: false, dimensions: null, error: null, reason: 'no_address' as const, durationMs: 0 },
        200,
      );
    }
    try {
      const [vector] = await embed(settings, providerPost(30_000), ['Hort connection test']);
      return c.json(
        {
          ok: true,
          dimensions: vector?.length ?? null,
          error: null,
          reason: null,
          durationMs: Date.now() - started,
        },
        200,
      );
    } catch (error) {
      if (!(error instanceof AiProviderError)) throw error;
      return c.json(
        {
          ok: false,
          dimensions: null,
          error: error.message,
          reason: 'failed' as const,
          durationMs: Date.now() - started,
        },
        200,
      );
    }
  });

  router.openapi(suggestRoute, async (c) => {
    const user = requireUser(c);
    const { db, config } = c.var.deps;
    const row = ownBookmark(db, user.id, c.req.valid('param').id);
    const provider = activeProvider(db, config);
    if (!provider || !userFeatures(db, config, user).tagSuggestions) {
      throw new AppError('AI_UNAVAILABLE', 'Tag suggestions are not available');
    }
    try {
      await generateTagSuggestions(db, user.id, row.id, provider, providerPost(CHAT_TIMEOUT_MS));
    } catch (error) {
      if (error instanceof AiProviderError) throw new AppError('AI_PROVIDER_FAILED', error.message);
      throw error;
    }
    return c.json(toApiBookmark(row, loadRelations(db, user.id, [row.id]).get(row.id)), 200);
  });

  router.openapi(summaryRoute, async (c) => {
    const user = requireUser(c);
    const { db, config } = c.var.deps;
    const row = ownBookmark(db, user.id, c.req.valid('param').id);
    const provider = activeProvider(db, config);
    if (!provider || !userFeatures(db, config, user).summaries) {
      throw new AppError('AI_UNAVAILABLE', 'Summaries are not available');
    }
    try {
      return c.json(
        await summarizeBookmark(db, user, row.id, provider, providerPost(CHAT_TIMEOUT_MS)),
        200,
      );
    } catch (error) {
      if (error instanceof AiProviderError) throw new AppError('AI_PROVIDER_FAILED', error.message);
      throw error;
    }
  });

  router.openapi(organizeRoute, async (c) => {
    const user = requireUser(c);
    const { db, config } = c.var.deps;
    const provider = activeProvider(db, config);
    if (!provider || !userFeatures(db, config, user).organize) {
      throw new AppError('AI_UNAVAILABLE', 'Sorting proposals are not available');
    }
    try {
      return c.json(
        await organizeProposals(db, user, provider, providerPost(CHAT_TIMEOUT_MS)),
        200,
      );
    } catch (error) {
      if (error instanceof AiProviderError) throw new AppError('AI_PROVIDER_FAILED', error.message);
      throw error;
    }
  });

  router.openapi(askRoute, async (c) => {
    const user = requireUser(c);
    const { db, config, services } = c.var.deps;
    const provider = activeProvider(db, config);
    const features = userFeatures(db, config, user);
    if (!provider || !features.chat)
      throw new AppError('AI_UNAVAILABLE', 'Asking is not available');
    const { question, history } = c.req.valid('json');
    try {
      return c.json(
        await askLibrary(
          { db, cache: services.ai.cache },
          user,
          question,
          history,
          provider,
          providerPost(CHAT_TIMEOUT_MS),
          features.semanticSearch,
        ),
        200,
      );
    } catch (error) {
      if (error instanceof AiProviderError) throw new AppError('AI_PROVIDER_FAILED', error.message);
      throw error;
    }
  });

  router.openapi(decideRoute, (c) => {
    const user = requireUser(c);
    const { db, config, services } = c.var.deps;
    const existing = ownBookmark(db, user.id, c.req.valid('param').id);
    const changed = decideTagSuggestions(db, user.id, existing.id, c.req.valid('json'));
    if (changed) {
      const queued = emitBookmarkEvent(db, user.id, 'bookmark.updated', [existing.id]);
      // Tags are part of the text the semantic index reads.
      if (enqueueAiIndex(db, config) || queued > 0) services.worker.notify();
    }
    const row = ownBookmark(db, user.id, existing.id);
    return c.json(toApiBookmark(row, loadRelations(db, user.id, [row.id]).get(row.id)), 200);
  });

  return router;
}
