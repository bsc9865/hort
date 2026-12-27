import { z } from 'zod';
import { tagListSchema } from './tag.js';

/** Model servers Hort can talk to (ADR 0047). */
export const AI_PROVIDERS = ['ollama', 'openai'] as const;
export const aiProviderSchema = z.enum(AI_PROVIDERS);
export type AiProvider = z.infer<typeof aiProviderSchema>;

const httpUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => value === '' || /^https?:\/\/[^\s]+$/i.test(value), {
    error: 'Must be an http(s) URL',
  });
const model = z.string().trim().max(200);

const shared = {
  /** Master switch of the instance; off by default. */
  enabled: z.boolean(),
  provider: aiProviderSchema,
  /** Ollama: e.g. http://ollama:11434 · OpenAI-compatible: base URL with /v1. */
  baseUrl: httpUrl,
  embeddingModel: model,
  chatModel: model,
  /** Features the instance offers (each person can still turn them off for themselves). */
  semanticSearch: z.boolean(),
  tagSuggestions: z.boolean(),
  /** Summaries of archived pages and "Ask your library" (ADR 0063); off until switched on. */
  summaries: z.boolean().default(false),
  chat: z.boolean().default(false),
  /** Proposals to sort bookmarks into collections (ADR 0064). */
  organize: z.boolean().default(false),
};

/** AI settings as the admin sees them: the API key is never returned. */
export const aiSettingsSchema = z
  .object({ ...shared, hasApiKey: z.boolean() })
  .meta({ id: 'AiSettings' });
export type AiSettings = z.infer<typeof aiSettingsSchema>;

/** Omitted `apiKey` keeps the stored one, an empty string removes it. */
export const updateAiSettingsSchema = z
  .object({ ...shared, apiKey: z.string().max(500).optional() })
  .meta({ id: 'UpdateAiSettings' });
export type UpdateAiSettings = z.infer<typeof updateAiSettingsSchema>;

/**
 * The settings to test, as typed in the form (not yet saved); an omitted field uses the saved
 * value, an omitted `apiKey` the stored key.
 */
export const aiTestRequestSchema = z
  .object({
    provider: aiProviderSchema,
    baseUrl: httpUrl,
    embeddingModel: model,
    apiKey: z.string().max(500),
  })
  .partial()
  .meta({ id: 'AiTestRequest' });
export type AiTestRequest = z.infer<typeof aiTestRequestSchema>;

export const aiTestResultSchema = z
  .object({
    ok: z.boolean(),
    /** Size of the embeddings the model returns. */
    dimensions: z.number().int().nullable(),
    /** The model server's own words (technical, in English). */
    error: z.string().nullable(),
    /** `no_address`: there is nothing to test yet; `failed`: see `error`. */
    reason: z.enum(['no_address', 'failed']).nullable(),
    durationMs: z.number().int().nonnegative(),
  })
  .meta({ id: 'AiTestResult' });
export type AiTestResult = z.infer<typeof aiTestResultSchema>;

const aiFeaturesSchema = z.object({
  semanticSearch: z.boolean(),
  tagSuggestions: z.boolean(),
  summaries: z.boolean().default(false),
  chat: z.boolean().default(false),
  organize: z.boolean().default(false),
});

/** What the signed-in person can use (all false when AI is off or disabled on the server). */
export const aiStatusSchema = z
  .object({
    /** The server turned AI off completely (AI_DISABLED); no AI interface at all. */
    disabledByServer: z.boolean(),
    /** The admin set up and switched on a provider. */
    available: z.boolean(),
    /** Offered by the instance and not turned off by this person. */
    features: aiFeaturesSchema,
    /** Offered by the instance (for this person's settings page). */
    offered: aiFeaturesSchema,
    /** Bookmarks of this person indexed for semantic search. */
    index: z.object({ embedded: z.number().int(), total: z.number().int() }),
  })
  .meta({ id: 'AiStatus' });
export type AiStatus = z.infer<typeof aiStatusSchema>;

/** Accept and/or reject suggested tags of a bookmark (names as in `suggestedTags`). */
export const tagSuggestionDecisionSchema = z
  .object({
    /** Become normal tags of the bookmark. */
    accept: tagListSchema.default([]),
    /** Are dropped and never suggested again for this bookmark. */
    reject: tagListSchema.default([]),
  })
  .strict()
  .meta({ id: 'TagSuggestionDecision' });
export type TagSuggestionDecision = z.infer<typeof tagSuggestionDecisionSchema>;

/** A stored AI summary of a bookmark's archived page (ADR 0063). */
export const bookmarkSummarySchema = z
  .object({ text: z.string(), model: z.string(), createdAt: z.iso.datetime() })
  .meta({ id: 'BookmarkSummary' });
export type BookmarkSummary = z.infer<typeof bookmarkSummarySchema>;

export const ASK_QUESTION_MAX = 2000;
export const ASK_HISTORY_MAX = 6;

export const askRequestSchema = z
  .object({
    question: z.string().trim().min(1).max(ASK_QUESTION_MAX),
    /** Earlier turns of this conversation, oldest first (the client keeps them). */
    history: z
      .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(8000) }))
      .max(ASK_HISTORY_MAX)
      .default([]),
  })
  .meta({ id: 'AskRequest' });
export type AskRequest = z.input<typeof askRequestSchema>;

export const askResponseSchema = z
  .object({
    /** Markdown; [1], [2] … refer to `sources`. */
    answer: z.string(),
    sources: z.array(
      z.object({
        n: z.number().int().positive(),
        id: z.string(),
        title: z.string(),
        url: z.string(),
      }),
    ),
  })
  .meta({ id: 'AskResponse' });
export type AskResponse = z.infer<typeof askResponseSchema>;

/** "Sort into collections" proposals (ADR 0064); nothing changes until they are applied. */
export const organizeResponseSchema = z
  .object({
    proposals: z.array(
      z.object({
        bookmark: z.object({ id: z.string(), title: z.string(), url: z.string() }),
        /** An existing collection (`collectionId`, `path`) or a new one (`name`). */
        target: z.union([
          z.object({ kind: z.literal('existing'), collectionId: z.string(), path: z.string() }),
          z.object({ kind: z.literal('new'), name: z.string() }),
        ]),
      }),
    ),
    /** Bookmarks without a collection in total (one request looks at up to 60). */
    unsorted: z.number().int().nonnegative(),
  })
  .meta({ id: 'OrganizeResponse' });
export type OrganizeResponse = z.infer<typeof organizeResponseSchema>;
