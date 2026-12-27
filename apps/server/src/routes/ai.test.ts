import {
  aiSettingsSchema,
  aiStatusSchema,
  aiTestResultSchema,
  askResponseSchema,
  organizeResponseSchema,
  bookmarkSummarySchema,
  bookmarkListResponseSchema,
  bookmarkSchema,
} from '@hort/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setRegistrationOpen } from '../auth/instance.js';
import { bookmarkTags, eq, snapshots } from '@hort/db';
import { createClient, createTestApp, expectApiError } from '../test/harness.js';
import { startFakeOllama } from '../test/fake-ollama.js';

let ollama: Awaited<ReturnType<typeof startFakeOllama>>;
/** What the fake chat model answers, and the prompts it saw. */
let chatAnswer = (_prompt: string) => '{}';
const prompts: string[] = [];
beforeAll(async () => {
  ollama = await startFakeOllama({
    chat: (prompt) => {
      prompts.push(prompt);
      return chatAnswer(prompt);
    },
  });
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
      features: {
        semanticSearch: false,
        tagSuggestions: false,
        summaries: false,
        chat: false,
        organize: false,
      },
      offered: {
        semanticSearch: false,
        tagSuggestions: false,
        summaries: false,
        chat: false,
        organize: false,
      },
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
    // The form's unsaved values are tested, the stored key with them.
    const draft = aiTestResultSchema.parse(
      await (await admin.post('/api/admin/ai/test', { embeddingModel: 'missing' })).json(),
    );
    expect(draft).toMatchObject({ ok: false, reason: 'failed' });
    expect(ollama.stats.lastAuthorization).toBe('Bearer secret-key');
    expect(
      aiTestResultSchema.parse(
        await (await admin.post('/api/admin/ai/test', { baseUrl: '' })).json(),
      ),
    ).toMatchObject({ ok: false, reason: 'no_address', error: null });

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

describe('tag suggestions', () => {
  const answer = '```json\n{"tags": ["recipes", "Breakfast", "baking"]}\n```';

  it('suggests tags for new bookmarks in the background; accept and reject them', async () => {
    const { admin, save, drain, db } = await setup();
    chatAnswer = () => '{"tags": []}';
    await save('Waffles', { tags: ['Recipes'] });
    await admin.put('/api/admin/ai', settings({ semanticSearch: false, tagSuggestions: true }));
    chatAnswer = (prompt) => (prompt.includes('Pancakes') ? answer : '{"tags": []}');
    // A local address, so the metadata job finishes (404) instead of retrying.
    const created = await save('Pancakes', { url: `${ollama.origin}/pancakes` });
    expect(created.suggestedTags).toEqual([]);
    await drain(); // metadata, then the suggestions
    const get = async () =>
      bookmarkSchema.parse(await (await admin.get(`/api/bookmarks/${created.id}`)).json());
    // The model's "recipes" is spelled like the existing tag.
    expect((await get()).suggestedTags).toEqual(['Recipes', 'Breakfast', 'baking']);
    expect(prompts.at(-1)).toContain('Existing tags: Recipes');

    // Suggestions are not tags yet: no tag, no filter match.
    const tagNames = async () =>
      ((await (await admin.get('/api/tags')).json()) as { items: { name: string }[] }).items.map(
        (t) => t.name,
      );
    expect(await tagNames()).toEqual(['Recipes']);
    expect((await get()).tags).toEqual([]);

    const decided = bookmarkSchema.parse(
      await (
        await admin.post(`/api/bookmarks/${created.id}/tag-suggestions/decision`, {
          accept: ['recipes'],
          reject: ['baking'],
        })
      ).json(),
    );
    expect(decided.tags).toEqual(['Recipes']);
    expect(decided.suggestedTags).toEqual(['Breakfast']);
    expect(
      db.select().from(bookmarkTags).where(eq(bookmarkTags.bookmarkId, created.id)).all(),
    ).toMatchObject([{ origin: 'ai', confirmed: true }]);

    // Asking again: neither the tag it has nor the rejected one comes back.
    const again = bookmarkSchema.parse(
      await (await admin.post(`/api/bookmarks/${created.id}/tag-suggestions`)).json(),
    );
    expect(again.suggestedTags).toEqual(['Breakfast']);
    expect(prompts.at(-1)).toContain('Already tagged: Recipes');

    // Typing a suggested tag settles it.
    await admin.patch(`/api/bookmarks/${created.id}`, { tags: ['Recipes', 'breakfast'] });
    await admin.patch(`/api/bookmarks/${created.id}`, { tags: ['Recipes'] });
    expect((await get()).suggestedTags).toEqual([]);
  });

  it('respects the switches, skips imports and reports a failing model server', async () => {
    const { admin, save, drain } = await setup();
    const { id } = await save('Pancakes');
    const suggest = () => admin.post(`/api/bookmarks/${id}/tag-suggestions`);
    await expectApiError(await suggest(), 409, 'AI_UNAVAILABLE');

    // Offered but turned off by this person: neither on demand nor in the background.
    await admin.put('/api/admin/ai', settings({ semanticSearch: false, tagSuggestions: true }));
    await admin.patch('/api/settings', { aiTagSuggestions: false });
    chatAnswer = () => answer;
    const chats = ollama.stats.chats;
    await expectApiError(await suggest(), 409, 'AI_UNAVAILABLE');
    await save('Crepes', { url: `${ollama.origin}/crepes` });
    await drain();
    expect(ollama.stats.chats).toBe(chats);
    await admin.patch('/api/settings', { aiTagSuggestions: true });

    // A garbled answer simply means no suggestions.
    chatAnswer = () => 'I like pancakes.';
    expect(bookmarkSchema.parse(await (await suggest()).json()).suggestedTags).toEqual([]);

    await admin.put(
      '/api/admin/ai',
      settings({ semanticSearch: false, tagSuggestions: true, baseUrl: 'http://127.0.0.1:9' }),
    );
    await expectApiError(await suggest(), 502, 'AI_PROVIDER_FAILED');

    // Deciding still works with AI off (e.g. suggestions from before).
    await admin.put('/api/admin/ai', settings({ enabled: false }));
    const decided = await admin.post(`/api/bookmarks/${id}/tag-suggestions/decision`, {
      accept: ['x'],
    });
    expect(bookmarkSchema.parse(await decided.json()).tags).toEqual(['x']);
  });
});

describe('summaries and asking the library', () => {
  const answerFor = (prompt: string) =>
    prompt.includes('summarize web pages')
      ? 'Summary: "Pancakes are thin cakes made in a pan."'
      : prompt.includes('Pancake guide')
        ? 'You saved a pancake guide [1]; it says to rest the batter [1].'
        : 'The sources do not say.';

  it('summarizes archived pages on request and stores the summary', async () => {
    const { admin, save, db } = await setup();
    chatAnswer = answerFor;
    const bookmark = await save('Pancake guide');
    const summarize = () => admin.post(`/api/bookmarks/${bookmark.id}/summary`);
    await expectApiError(await summarize(), 409, 'AI_UNAVAILABLE');
    await admin.put('/api/admin/ai', settings({ semanticSearch: false, summaries: true }));
    // Nothing archived yet.
    await expectApiError(await summarize(), 409, 'CONFLICT');
    db.insert(snapshots)
      .values({
        bookmarkId: bookmark.id,
        kind: 'readable',
        file: 'x/readable.html',
        mimeType: 'text/html',
        size: 10,
        contentHash: 'h',
        text: 'Mix flour, milk and eggs. Let the batter rest. Fry thin cakes.',
      })
      .run();
    const summary = bookmarkSummarySchema.parse(await (await summarize()).json());
    expect(summary.text).toBe('Pancakes are thin cakes made in a pan.');
    expect(prompts.at(-1)).toContain('Let the batter rest.');
    const again = bookmarkSchema.parse(
      await (await admin.get(`/api/bookmarks/${bookmark.id}`)).json(),
    );
    expect(again.summary?.text).toBe('Pancakes are thin cakes made in a pan.');
    // Each person can turn it off.
    await admin.patch('/api/settings', { aiSummaries: false });
    await expectApiError(await summarize(), 409, 'AI_UNAVAILABLE');
  });

  it('answers questions from the bookmarks and lists the cited sources', async () => {
    const { admin, save } = await setup();
    chatAnswer = answerFor;
    const guide = await save('Pancake guide', { description: 'Rest the batter for 20 minutes' });
    await save('Rust book');
    const ask = (body: unknown) => admin.post('/api/ai/ask', body);
    await expectApiError(await ask({ question: 'pancakes?' }), 409, 'AI_UNAVAILABLE');
    await admin.put('/api/admin/ai', settings({ semanticSearch: false, chat: true }));
    const result = askResponseSchema.parse(
      await (await ask({ question: 'How long should pancake batter rest?' })).json(),
    );
    expect(result.answer).toContain('[1]');
    expect(result.sources).toEqual([
      { n: 1, id: guide.id, title: 'Pancake guide', url: 'https://pancake-guide.example/' },
    ]);
    // Only matching bookmarks are shown to the model, with their text.
    expect(prompts.at(-1)).toContain('[1] Pancake guide');
    expect(prompts.at(-1)).toContain('Rest the batter for 20 minutes');
    expect(prompts.at(-1)).not.toContain('Rust book');

    // The conversation continues with the earlier turns.
    const follow = askResponseSchema.parse(
      await (
        await ask({
          question: 'And quantum physics?',
          history: [
            { role: 'user', content: 'How long should pancake batter rest?' },
            { role: 'assistant', content: result.answer },
          ],
        })
      ).json(),
    );
    expect(follow.sources).toEqual([]);
    expect(prompts.at(-1)).toContain(result.answer);
    await expectApiError(await ask({ question: '' }), 400, 'VALIDATION_FAILED');
  });
});

describe('sorting into collections', () => {
  it('proposes existing or new collections for unsorted bookmarks, changing nothing', async () => {
    const { admin, save } = await setup();
    const cooking = (await (await admin.post('/api/collections', { name: 'Cooking' })).json()) as {
      id: string;
    };
    await save('Sorted already', { collectionIds: [cooking.id] });
    const pasta = await save('Pasta basics');
    const flight = await save('Cheap flights');
    chatAnswer = (prompt) =>
      prompt.includes('sort bookmarks into the collections')
        ? JSON.stringify({
            assign: [
              {
                b: prompt.indexOf('Pasta basics') < prompt.indexOf('Cheap flights') ? 1 : 2,
                c: 'cooking',
              },
              {
                b: prompt.indexOf('Pasta basics') < prompt.indexOf('Cheap flights') ? 2 : 1,
                c: 'NEW: Travel',
              },
            ],
          })
        : '{}';
    await expectApiError(await admin.post('/api/ai/organize'), 409, 'AI_UNAVAILABLE');
    await admin.put('/api/admin/ai', settings({ semanticSearch: false, organize: true }));
    const result = organizeResponseSchema.parse(
      await (await admin.post('/api/ai/organize')).json(),
    );
    expect(result.unsorted).toBe(2);
    expect(prompts.at(-1)).not.toContain('Sorted already');
    expect(prompts.at(-1)).toContain('- Cooking');
    const byTitle = new Map(result.proposals.map((p) => [p.bookmark.title, p.target]));
    expect(byTitle.get('Pasta basics')).toEqual({
      kind: 'existing',
      collectionId: cooking.id,
      path: 'Cooking',
    });
    expect(byTitle.get('Cheap flights')).toEqual({ kind: 'new', name: 'Travel' });
    // Nothing moved yet.
    const again = bookmarkSchema.parse(
      await (await admin.get(`/api/bookmarks/${pasta.id}`)).json(),
    );
    expect(again.collections).toEqual([]);
    expect(flight.collections).toEqual([]);
  });
});
