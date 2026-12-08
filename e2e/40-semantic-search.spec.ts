import {
  FIXTURE_ORIGIN,
  ensureAdmin,
  expect,
  expectNoA11yViolations,
  login,
  test,
} from './fixtures.js';

const OFF = {
  enabled: false,
  provider: 'ollama',
  baseUrl: '',
  embeddingModel: 'nomic-embed-text',
  chatModel: 'llama3.2',
  semanticSearch: true,
  tagSuggestions: false,
  apiKey: '',
};

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
});

// The instance is shared by all specs: always switch AI off again.
test.afterEach(async ({ page }) => {
  await page.request.put('/api/admin/ai', { data: OFF });
});

test('semantic search: set up the model server, find by meaning, find similar', async ({
  page,
}) => {
  // Own descriptions, so the fixture page's shared one does not make everything alike.
  for (const [title, description] of [
    ['Fast cars review', 'Engines and speed'],
    ['Vehicle maintenance guide', 'Keep it running'],
    ['Sourdough bread', 'Baking at home'],
  ] as const) {
    await page.request.post('/api/bookmarks', {
      data: {
        url: `${FIXTURE_ORIGIN}/article?semantic=${encodeURIComponent(title)}`,
        title,
        description,
      },
    });
  }

  // The admin sets up the model server in the settings and tests it.
  await page.goto('/settings?section=admin');
  const admin = page.getByRole('region', { name: 'AI (for everyone on this instance)' });
  await admin.getByLabel('Switch AI on').check();
  await admin.getByLabel('Model server address').fill(`${FIXTURE_ORIGIN}/ollama`);
  await admin.getByLabel('Embedding model').fill('fake-embed');
  await admin.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('AI settings saved.')).toBeVisible();
  await admin.getByRole('button', { name: 'Test connection' }).click();
  await expect(admin.getByText(/Connection works: 1024 dimensions/)).toBeVisible();
  await expectNoA11yViolations(page);

  // Everything gets indexed in the background; the personal section shows the progress.
  await page.getByRole('link', { name: /^AI\b/ }).click();
  const personal = page.getByRole('region', { name: 'AI features' });
  await expect(personal.getByLabel('Semantic search')).toBeChecked();
  await expect(personal.getByText(/Indexed: (\d+) of \1 bookmarks\./)).toBeVisible({
    timeout: 20_000,
  });

  // "automobile" appears in no title, but means the same as cars and vehicles.
  await page.goto(`/library?q=${encodeURIComponent('automobile')}`);
  const results = page.getByRole('list', { name: 'Search results' });
  const cars = results.getByRole('listitem').filter({ hasText: 'Fast cars review' });
  await expect(cars).toBeVisible();
  await expect(cars.getByText('Meaning', { exact: true })).toBeVisible();
  await expect(
    results.getByRole('listitem').filter({ hasText: 'Vehicle maintenance guide' }),
  ).toBeVisible();
  // Only by meaning (ADR 0089): the same hits, each marked as found by meaning.
  await page
    .getByRole('group', { name: 'Search in' })
    .getByRole('button', { name: 'By meaning' })
    .click();
  await expect(page).toHaveURL(/mode=meaning/);
  await expect(cars.getByText('Meaning', { exact: true })).toBeVisible();
  await expect(results.getByRole('listitem').filter({ hasText: 'Sourdough bread' })).toBeHidden();
  await expectNoA11yViolations(page);

  // Find similar from a bookmark.
  await cars.getByRole('link', { name: 'Bookmarks similar to “Fast cars review”' }).click();
  await expect(
    page.getByRole('heading', { name: 'Similar to “Fast cars review”', level: 1 }),
  ).toBeVisible();
  // Most similar first (all fixture pages share a description, so others follow).
  await expect(
    page.getByRole('list', { name: 'Bookmarks' }).getByRole('listitem').first(),
  ).toContainText('Vehicle maintenance guide');
  await expectNoA11yViolations(page);
});

test('tag suggestions: accept, reject and ask again', async ({ page }) => {
  const url = (name: string) => `${FIXTURE_ORIGIN}/article?tags=${encodeURIComponent(name)}`;
  // An existing tag the model should reuse.
  await page.request.post('/api/bookmarks', {
    data: { url: url('waffles'), title: 'Waffle iron tips', tags: ['Recipes'] },
  });
  await page.request.put('/api/admin/ai', {
    data: {
      ...OFF,
      enabled: true,
      baseUrl: `${FIXTURE_ORIGIN}/ollama`,
      embeddingModel: 'fake-embed',
      chatModel: 'fake-chat',
      semanticSearch: false,
      tagSuggestions: true,
    },
  });

  // The admin can see the switch; so can everyone for themselves.
  await page.goto('/settings?section=admin');
  await expect(
    page
      .getByRole('region', { name: 'AI (for everyone on this instance)' })
      .getByLabel('Tag suggestions'),
  ).toBeChecked();
  await page.getByRole('link', { name: /^AI\b/ }).click();
  await expect(
    page.getByRole('region', { name: 'AI features' }).getByLabel('Tag suggestions'),
  ).toBeChecked();

  // A new bookmark gets suggestions in the background.
  await page.request.post('/api/bookmarks', {
    data: { url: url('pancakes'), title: 'Sunday pancake stack', description: 'Sunday morning' },
  });
  await page.goto(`/library?q=${encodeURIComponent('Sunday pancake stack')}`);
  const item = page
    .getByRole('list', { name: 'Search results' })
    .getByRole('listitem')
    .filter({ hasText: 'Sunday pancake stack' });
  const suggested = item.getByRole('list', { name: 'Suggested tags', exact: true });
  await expect(async () => {
    await page.reload();
    await expect(suggested.getByRole('button', { name: 'Accept tag #Recipes' })).toBeVisible({
      timeout: 1000,
    });
  }).toPass({ timeout: 20_000 });
  await expectNoA11yViolations(page);

  await suggested.getByRole('button', { name: 'Reject suggestion #breakfast' }).click();
  await expect(suggested.getByRole('button', { name: 'Accept tag #breakfast' })).toBeHidden();
  await suggested.getByRole('button', { name: 'Accept tag #Recipes' }).click();
  await expect(item.getByRole('list', { name: 'Tags', exact: true })).toContainText('#Recipes');
  await expect(item.getByRole('list', { name: 'Suggested tags', exact: true })).toBeHidden();

  // Asking again in the edit form: the tag it has and the rejected one do not come back.
  await item.getByRole('button', { name: 'Edit: Sunday pancake stack' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit bookmark' });
  await dialog.getByRole('button', { name: 'Suggest tags' }).click();
  await expect(dialog.getByText('No new suggestions.')).toBeVisible();
  await expectNoA11yViolations(page);
});

test('summaries and "ask your library" answer from the own bookmarks', async ({ page }) => {
  // Archiving runs a real browser; allow for slow CI machines.
  test.setTimeout(150_000);
  const title = `Long Read Source ${String(Date.now())}`;
  const { id } = (await (
    await page.request.post('/api/bookmarks', {
      data: { url: `${FIXTURE_ORIGIN}/long-read?summary=${String(Date.now())}`, title },
    })
  ).json()) as { id: string };
  await page.request.post(`/api/bookmarks/${id}/archive`);
  await expect
    .poll(
      async () =>
        (
          (await (await page.request.get(`/api/bookmarks/${id}/snapshots`)).json()) as {
            archive: { state: string } | null;
          }
        ).archive?.state,
      { timeout: 90_000 },
    )
    .toBe('done');
  await page.request.put('/api/admin/ai', {
    data: {
      ...OFF,
      enabled: true,
      baseUrl: `${FIXTURE_ORIGIN}/ollama`,
      embeddingModel: 'fake-embed',
      chatModel: 'fake-chat',
      semanticSearch: false,
      summaries: true,
      chat: true,
    },
  });

  await page.goto(`/library?q=${encodeURIComponent(`"${title}"`)}`);
  const item = page
    .getByRole('list', { name: 'Search results' })
    .getByRole('listitem')
    .filter({ hasText: title });
  await item.getByRole('button', { name: `Summarize: “${title}”` }).click();
  await item.locator('summary', { hasText: 'Summary' }).click();
  await expect(
    item.getByText('Archived pages stay readable after the original disappears.'),
  ).toBeVisible();
  await expectNoA11yViolations(page);

  // The library views (with "Ask") show when not searching.
  await page.goto('/library');
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('menuitem', { name: 'Ask', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ask your library', level: 1 })).toBeVisible();
  await page
    .getByLabel('Your question')
    .fill('What happens to archived pages after the original disappears?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  const conversation = page.getByRole('list', { name: 'Conversation' });
  await expect(conversation.getByText('Your archive keeps pages readable [1].')).toBeVisible();
  await expect(
    conversation.getByRole('list', { name: 'Sources' }).getByRole('link'),
  ).not.toHaveCount(0);
  await expectNoA11yViolations(page);
});

test('sort into collections: AI proposals are reviewed and applied, with undo', async ({
  page,
}) => {
  const stamp = String(Date.now());
  for (const n of ['1', '2']) {
    await page.request.post('/api/bookmarks', {
      data: {
        url: `${FIXTURE_ORIGIN}/article?organize=${stamp}-${n}`,
        title: `Organize me ${stamp}-${n}`,
      },
    });
  }
  await page.request.put('/api/admin/ai', {
    data: {
      ...OFF,
      enabled: true,
      baseUrl: `${FIXTURE_ORIGIN}/ollama`,
      embeddingModel: 'fake-embed',
      chatModel: 'fake-chat',
      semanticSearch: false,
      organize: true,
    },
  });
  await page.goto('/tidy');
  const section = page.getByRole('region', { name: 'Sort into collections (AI)' });
  await section.getByRole('button', { name: 'Get proposals' }).click();
  const list = section.getByRole('list');
  await expect(list.getByText(`Organize me ${stamp}-1`)).toBeVisible();
  await expect(list.getByText('E2E Sorted').first()).toBeVisible();
  await expectNoA11yViolations(page);
  // Leave one out.
  await list.getByRole('checkbox', { name: new RegExp(`Organize me ${stamp}-2`) }).uncheck();
  await section.getByRole('button', { name: /^Apply \d+$/ }).click();
  await expect(page.getByText(/^Sorted \d+ bookmarks?\.$/)).toBeVisible();

  const lookup = async (n: string) =>
    (
      (await (
        await page.request.get(
          `/api/bookmarks/lookup?url=${encodeURIComponent(`${FIXTURE_ORIGIN}/article?organize=${stamp}-${n}`)}`,
        )
      ).json()) as { bookmark: { collectionPaths: string[] } }
    ).bookmark.collectionPaths;
  expect(await lookup('1')).toEqual(['E2E Sorted']);
  expect(await lookup('2')).toEqual([]);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Undone.', { exact: true })).toBeVisible();
  expect(await lookup('1')).toEqual([]);
});
