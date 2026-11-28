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
  tagSuggestions: true,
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
  await page.goto('/settings');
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
  await expect(cars.getByText('by meaning')).toBeVisible();
  await expect(
    results.getByRole('listitem').filter({ hasText: 'Vehicle maintenance guide' }),
  ).toBeVisible();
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
