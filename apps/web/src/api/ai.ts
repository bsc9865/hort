import type {
  AiSettings,
  AiStatus,
  AiTestRequest,
  AiTestResult,
  Bookmark,
  UpdateAiSettings,
} from '@hort/shared';
import { queryOptions } from '@tanstack/react-query';
import { api, omitUndefined, unwrap } from './client.js';

export const aiKeys = {
  all: ['ai'] as const,
  status: ['ai', 'status'] as const,
  settings: ['ai', 'settings'] as const,
};

/** What this person can use; polls while the semantic index is being built. */
export const aiStatusQuery = queryOptions({
  queryKey: aiKeys.status,
  queryFn: ({ signal }): Promise<AiStatus> => unwrap(api.GET('/ai/status', { signal })),
  staleTime: 60_000,
});

export const aiSettingsQuery = queryOptions({
  queryKey: aiKeys.settings,
  queryFn: ({ signal }): Promise<AiSettings> => unwrap(api.GET('/admin/ai', { signal })),
});

export function saveAiSettings(body: UpdateAiSettings): Promise<AiSettings> {
  const { apiKey, ...rest } = body;
  return unwrap(
    api.PUT('/admin/ai', { body: { ...rest, ...(apiKey === undefined ? {} : { apiKey }) } }),
  );
}

/** Tests the given (unsaved) settings; omitted ones, and an omitted key, are the saved ones. */
export function testAi(draft: AiTestRequest = {}): Promise<AiTestResult> {
  return unwrap(api.POST('/admin/ai/test', { body: omitUndefined(draft) }));
}

/** Asks the model for tags of a bookmark now (ADR 0048); returns it with `suggestedTags`. */
export function suggestTags(bookmarkId: string): Promise<Bookmark> {
  return unwrap(
    api.POST('/bookmarks/{id}/tag-suggestions', { params: { path: { id: bookmarkId } } }),
  );
}

export function decideTagSuggestions(
  bookmarkId: string,
  body: { accept?: string[]; reject?: string[] },
): Promise<Bookmark> {
  return unwrap(
    api.POST('/bookmarks/{id}/tag-suggestions/decision', {
      params: { path: { id: bookmarkId } },
      body: { accept: body.accept ?? [], reject: body.reject ?? [] },
    }),
  );
}
