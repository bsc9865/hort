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

export const aiTestResultSchema = z
  .object({
    ok: z.boolean(),
    /** Size of the embeddings the model returns. */
    dimensions: z.number().int().nullable(),
    error: z.string().nullable(),
    durationMs: z.number().int().nonnegative(),
  })
  .meta({ id: 'AiTestResult' });
export type AiTestResult = z.infer<typeof aiTestResultSchema>;

/** What the signed-in person can use (all false when AI is off or disabled on the server). */
export const aiStatusSchema = z
  .object({
    /** The server turned AI off completely (AI_DISABLED); no AI interface at all. */
    disabledByServer: z.boolean(),
    /** The admin set up and switched on a provider. */
    available: z.boolean(),
    /** Offered by the instance and not turned off by this person. */
    features: z.object({ semanticSearch: z.boolean(), tagSuggestions: z.boolean() }),
    /** Offered by the instance (for this person's settings page). */
    offered: z.object({ semanticSearch: z.boolean(), tagSuggestions: z.boolean() }),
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
