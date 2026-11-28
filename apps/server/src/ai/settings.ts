import { AiProviderError, type PostJson, type ProviderConfig } from '@hort/ai';
import { eq, instanceSettings, type DbExecutor, type UserRow } from '@hort/db';
import {
  aiProviderSchema,
  parseUserSettings,
  type AiSettings,
  type UpdateAiSettings,
} from '@hort/shared';
import { z } from 'zod';
import type { Config } from '../config.js';
import { AppError } from '../errors.js';
import { FetchFailedError, safeFetch, UrlNotAllowedError } from '../fetch/safe-fetch.js';

const SETTINGS_KEY = 'ai';

const storedSchema = z.object({
  enabled: z.boolean(),
  provider: aiProviderSchema,
  baseUrl: z.string(),
  apiKey: z.string(),
  embeddingModel: z.string(),
  chatModel: z.string(),
  semanticSearch: z.boolean(),
  tagSuggestions: z.boolean(),
  // Added later (ADR 0063): stored settings from before have none.
  summaries: z.boolean().default(false),
  chat: z.boolean().default(false),
  organize: z.boolean().default(false),
});
export type StoredAiSettings = z.infer<typeof storedSchema>;

export const DEFAULT_AI_SETTINGS: StoredAiSettings = {
  enabled: false,
  provider: 'ollama',
  baseUrl: '',
  apiKey: '',
  embeddingModel: 'nomic-embed-text',
  chatModel: 'llama3.2',
  semanticSearch: true,
  // Asks the chat model for every new bookmark: an explicit choice of the admin.
  tagSuggestions: false,
  summaries: false,
  chat: false,
  organize: false,
};

export function loadAiSettings(db: DbExecutor): StoredAiSettings {
  const value = db
    .select()
    .from(instanceSettings)
    .where(eq(instanceSettings.key, SETTINGS_KEY))
    .get()?.value;
  const parsed = storedSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_AI_SETTINGS;
}

export function toApiAiSettings(stored: StoredAiSettings): AiSettings {
  const { apiKey, ...rest } = stored;
  return { ...rest, hasApiKey: apiKey !== '' };
}

/** Saves the settings; an omitted key is kept. Switching on needs an address and a model. */
export function saveAiSettings(db: DbExecutor, update: UpdateAiSettings): StoredAiSettings {
  const current = loadAiSettings(db);
  const next: StoredAiSettings = { ...update, apiKey: update.apiKey ?? current.apiKey };
  if (next.enabled) {
    const missing = [
      ...(next.baseUrl === '' ? [['baseUrl']] : []),
      ...(next.embeddingModel === '' ? [['embeddingModel']] : []),
      ...((next.tagSuggestions || next.summaries || next.chat || next.organize) &&
      next.chatModel === ''
        ? [['chatModel']]
        : []),
    ];
    if (missing.length > 0) {
      throw new AppError(
        'VALIDATION_FAILED',
        'Address and models are needed to switch AI on',
        missing.map((path) => ({ path, code: 'required' })),
      );
    }
  }
  db.insert(instanceSettings)
    .values({ key: SETTINGS_KEY, value: next })
    .onConflictDoUpdate({
      target: instanceSettings.key,
      set: { value: next, updatedAt: new Date() },
    })
    .run();
  return next;
}

/** The provider to use, or null when AI is off, disabled on the server or not set up. */
export function activeProvider(db: DbExecutor, config: Config): ProviderConfig | null {
  if (config.aiDisabled) return null;
  const settings = loadAiSettings(db);
  if (!settings.enabled || settings.baseUrl === '') return null;
  return settings;
}

export interface AiFeatures {
  semanticSearch: boolean;
  tagSuggestions: boolean;
  summaries: boolean;
  chat: boolean;
  organize: boolean;
}

/** What the instance offers (provider set up and feature switched on by the admin). */
export function offeredFeatures(db: DbExecutor, config: Config): AiFeatures {
  const provider = activeProvider(db, config);
  const settings = loadAiSettings(db);
  return {
    semanticSearch: provider !== null && settings.semanticSearch && settings.embeddingModel !== '',
    tagSuggestions: provider !== null && settings.tagSuggestions && settings.chatModel !== '',
    summaries: provider !== null && settings.summaries && settings.chatModel !== '',
    chat: provider !== null && settings.chat && settings.chatModel !== '',
    organize: provider !== null && settings.organize && settings.chatModel !== '',
  };
}

/** Offered and not turned off by this person. */
export function userFeatures(db: DbExecutor, config: Config, user: UserRow): AiFeatures {
  const offered = offeredFeatures(db, config);
  const settings = parseUserSettings(user.settings);
  return {
    semanticSearch: offered.semanticSearch && settings.aiSemanticSearch,
    tagSuggestions: offered.tagSuggestions && settings.aiTagSuggestions,
    summaries: offered.summaries && settings.aiSummaries,
    chat: offered.chat && settings.aiChat,
    organize: offered.organize && settings.aiOrganize,
  };
}

/**
 * HTTP for the model server. The address is set by the admin and typically on the local
 * network (Ollama), so private addresses are allowed for it – unlike every other fetch.
 */
export function providerPost(timeoutMs = 60_000): PostJson {
  return async (url, body, headers) => {
    try {
      const response = await safeFetch(url, {
        method: 'POST',
        body: Buffer.from(JSON.stringify(body)),
        headers,
        accept: 'application/json',
        maxBytes: 32 * 1024 * 1024,
        timeoutMs,
        maxRedirects: 0,
        allowErrorStatus: true,
        isAllowedAddress: () => true,
      });
      let json: unknown = null;
      try {
        json = JSON.parse(response.body.toString('utf8'));
      } catch {
        // Not JSON (e.g. a proxy error page): the status tells what happened.
      }
      return { status: response.status, json };
    } catch (error) {
      if (error instanceof FetchFailedError || error instanceof UrlNotAllowedError) {
        throw new AiProviderError(error.message);
      }
      throw error;
    }
  };
}
