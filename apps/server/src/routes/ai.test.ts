import {
  aiSettingsSchema,
  aiStatusSchema,
  aiTestResultSchema,
  bookmarkListResponseSchema,
  bookmarkSchema,
} from '@hort/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';
import { startFakeOllama } from '../test/fake-ollama.js';

let ollama: Awaited<ReturnType<typeof startFakeOllama>>;
beforeAll(async () => {
  ollama = await startFakeOllama();
});
afterAll(async () => {
  await ollama.close();
});

const settings = (overrides: Record<string, unknown> = {}) => ({
  enabled: true,
  provider: 'ollama',
  baseUrl: ollama.origin,
  embeddingModel: 'fake-embed',
  chatModel: 'fake-chat',
  semanticSearch: true,
  tagSuggestions: false,
  ...overrides,
});

async function setup(env: Record<string, string> = {}) {
  const ctx = createTestApp(env);
  const admin = createClient(ctx.app);
  await admin.post('/api/auth/register', { email: 'admin@example.org', password: 'correct horse' });
  const save = async (title: string, extra: Record<string, unknown> = {}) =>
    bookmarkSchema.parse(
      await (
        await admin.post('/api/bookmarks', {
          url: `https://${title.toLowerCase().replaceAll(' ', '-')}.example/`,
          title,
          ...extra,
        })
      ).json(),
    );
  const search = async (query: string) =>
    bookmarkListResponseSchema.parse(await (await admin.get(`/api/bookmarks?${query}`)).json());
  const titles = (list: { items: { title: string }[] }) => list.items.map((b) => b.title);
  const status = async () => aiStatusSchema.parse(await (await admin.get('/api/ai/status')).json());
  const drain = async () => {
    while ((await ctx.services.worker.runDue()) > 0);
  };
  return { ...ctx, admin, save, search, titles, status, drain };
}

describe('AI settings', () => {
  it('is off by default and shows nothing', async () => {
    const { admin, status } = await setup();
    expect(await status()).toEqual({
      disabledByServer: false,
      available: false,
      features: { semanticSearch: false, tagSuggestions: false },
      offered: { semanticSearch: false, tagSuggestions: false },
      index: { embedded: 0, total: 0 },
    });
    expect(aiSettingsSchema.parse(await (await admin.get('/api/admin/ai')).json())).toMatchObject({
      enabled: false,
      provider: 'ollama',
      hasApiKey: false,
    });
  });

  it('lets the admin set up and test a provider, keeping the key secret', async () => {
    const { admin, app, db } = await setup();
    await expectApiError(
      await admin.put('/api/admin/ai', settings({ baseUrl: '' })),
      400,
      'VALIDATION_FAILED',
    );
    const saved = aiSettingsSchema.parse(
      await (await admin.put('/api/admin/ai', settings({ apiKey: 'secret-key' }))).json(),
    );
    expect(saved).toMatchObject({ enabled: true, hasApiKey: true });
    expect(JSON.stringify(saved)).not.toContain('secret-key');
    const test = aiTestResultSchema.parse(await (await admin.post('/api/admin/ai/test')).json());
    expect(test).toMatchObject({ ok: true, dimensions: 64, error: null });
    expect(ollama.stats.lastAuthorization).toBe('Bearer secret-key');

    // Omitting the key keeps it; an empty one removes it.
    await admin.put('/api/admin/ai', settings({ embeddingModel: 'missing' }));
    const failed = aiTestResultSchema.parse(await (await admin.post('/api/admin/ai/test')).json());
    expect(failed).toMatchObject({
      ok: false,
      error: 'model "missing" not found, try pulling it first',
    });
    expect(
      aiSettingsSchema.parse(
        await (await admin.put('/api/admin/ai', settings({ apiKey: '' }))).json(),
      ).hasApiKey,
    ).toBe(false);

    // Only admins, only in the browser.
    setRegistrationOpen(db, true);
    const other = createClient(app);
    await other.post('/api/auth/register', { email: 'bob@example.org', password: 'correct horse' });
    await expectApiError(await other.get('/api/admin/ai'), 403, 'FORBIDDEN');
    expect((await other.get('/api/ai/status')).status).toBe(200);
  });

  it('can be switched off for good on the server', async () => {
    const { admin, status, save, search } = await setup({ AI_DISABLED: 'true' });
    await expectApiError(await admin.put('/api/admin/ai', settings()), 409, 'CONFLICT');
    await expectApiError(await admin.get('/api/admin/ai'), 409, 'CONFLICT');
    expect((await status()).disabledByServer).toBe(true);
    await save('Fast cars');
    expect((await search('q=auto')).semantic).toBeUndefined();
  });
});

describe('semantic search', () => {
  it('indexes bookmarks and finds them by meaning, fused with keyword matches', async () => {
    const { admin, save, search, titles, status, drain } = await setup();
    await save('Fast cars review');
    await save('Vehicle maintenance guide');
    await save('Pancake recipe', { tags: ['food'] });
    await admin.put('/api/admin/ai', settings());
    expect((await status()).index).toEqual({ embedded: 0, total: 3 });
    await drain();
    expect(await status()).toMatchObject({
      available: true,
      features: { semanticSearch: true },
      index: { embedded: 3, total: 3 },
    });

    // "automobile" appears nowhere, but means the same as cars and vehicles.
    const byMeaning = await search('q=automobile');
    expect(byMeaning.semantic).toBe(true);
    expect(titles(byMeaning).sort()).toEqual(['Fast cars review', 'Vehicle maintenance guide']);
    expect(byMeaning.semanticIds).toHaveLength(2);
    expect(byMeaning.total).toBe(2);

    // Keyword matches come first and keep their highlights; filters apply to both.
    const mixed = await search('q=vehicle');
    expect(titles(mixed)[0]).toBe('Vehicle maintenance guide');
    expect(Object.keys(mixed.highlights)).toHaveLength(1);
    expect(titles(await search('q=automobile%20-site:fast-cars-review.example'))).toEqual([
      'Vehicle maintenance guide',
    ]);
    expect(titles(await search('q=automobile%20tag:food'))).toEqual([]);

    // Unchanged bookmarks are not embedded again; changed ones are.
    const before = ollama.stats.embedded;
    await drain();
    expect(ollama.stats.embedded).toBe(before);
  });

  it('finds similar bookmarks and updates the index when a bookmark changes', async () => {
    const { admin, save, search, titles, drain } = await setup();
    const cars = await save('Fast cars review');
    await save('Vehicle maintenance guide');
    const pancake = await save('Pancake recipe');
    await admin.put('/api/admin/ai', settings());
    await drain();
    expect(titles(await search(`similarTo=${cars.id}`))).toEqual(['Vehicle maintenance guide']);
    expect(titles(await search(`similarTo=${pancake.id}`))).toEqual([]);

    await admin.patch(`/api/bookmarks/${pancake.id}`, { title: 'Automobile pancake' });
    await drain();
    expect(titles(await search(`similarTo=${cars.id}`))).toContain('Automobile pancake');
  });

  it('respects the personal switch and falls back to keywords when the model is down', async () => {
    const { admin, save, search, drain } = await setup();
    await save('Fast cars review');
    await admin.put('/api/admin/ai', settings());
    await drain();
    await admin.patch('/api/settings', { aiSemanticSearch: false });
    expect((await search('q=automobile')).semantic).toBeUndefined();
    await admin.patch('/api/settings', { aiSemanticSearch: true });

    await admin.put('/api/admin/ai', settings({ baseUrl: 'http://127.0.0.1:9' }));
    const down = await search('q=review%20vehicles');
    expect(down.semantic).toBeUndefined();
    expect(down.items.map((b) => b.title)).toEqual([]);
    expect((await search('q=review')).items).toHaveLength(1);
  });
});
