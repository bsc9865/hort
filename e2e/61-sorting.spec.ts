import type { Page } from '@playwright/test';
import {
  FIXTURE_ORIGIN,
  ensureAdmin,
  expect,
  expectNoA11yViolations,
  login,
  resetViews,
  test,
} from './fixtures.js';

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
  await resetViews(page.request);
});

const titles = (page: Page) =>
  page.getByRole('list', { name: 'Bookmarks' }).getByRole('link', { name: /^Sort / });

test('sort a collection, keep it per collection and apply it to all (ADR 0106, #6)', async ({
  page,
}) => {
  const collection = (await (
    await page.request.post('/api/collections', { data: { name: 'Sorting test' } })
  ).json()) as { id: string };
  const ids: Record<string, string> = {};
  for (const name of ['Sort Cherry', 'Sort Apple', 'Sort Banana']) {
    const bookmark = (await (
      await page.request.post('/api/bookmarks', {
        data: {
          url: `${FIXTURE_ORIGIN}/article?sort=${name.split(' ')[1] ?? ''}`,
          title: name,
          collectionIds: [collection.id],
        },
      })
    ).json()) as { id: string };
    ids[name] = bookmark.id;
  }
  // Banana is used most.
  for (let i = 0; i < 3; i++)
    await page.request.post(`/api/bookmarks/${ids['Sort Banana'] ?? ''}/opened`);
  await page.request.post(`/api/bookmarks/${ids['Sort Cherry'] ?? ''}/opened`);

  await page.goto(`/library?collection=${collection.id}`);
  await expect(titles(page)).toHaveText([/Sort Banana/, /Sort Apple/, /Sort Cherry/]);
  const sort = page.getByRole('combobox', { name: 'Sort', exact: true });
  await sort.selectOption({ label: 'Title A–Z' });
  await expect(titles(page)).toHaveText([/Sort Apple/, /Sort Banana/, /Sort Cherry/]);
  await sort.selectOption({ label: 'Most opened' });
  await expect(titles(page)).toHaveText([/Sort Banana/, /Sort Cherry/, /Sort Apple/]);
  await expectNoA11yViolations(page);

  // Remembered for this collection – after a reload too – while the library stays newest first.
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Sort', exact: true })).toHaveValue('mostOpened');
  await page.goto('/library');
  await expect(page.getByRole('combobox', { name: 'Sort', exact: true })).toHaveValue('newest');

  // "Apply to all collections" makes it the general view, after asking.
  await page.goto(`/library?collection=${collection.id}`);
  await page.getByRole('button', { name: 'Apply to all collections' }).click();
  const dialog = page.getByRole('dialog', { name: 'Use this view everywhere?' });
  await expect(dialog).toContainText('“Most opened”');
  await dialog.getByRole('button', { name: 'Apply to all' }).click();
  await expect(page.getByText('The whole library now uses this view.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Apply to all collections' })).toHaveCount(0);
  await page.goto('/library');
  await expect(page.getByRole('combobox', { name: 'Sort', exact: true })).toHaveValue('mostOpened');

  // Back to the default for the other tests.
  await page
    .getByRole('combobox', { name: 'Sort', exact: true })
    .selectOption({ label: 'Newest first' });
  await expect(page.getByRole('combobox', { name: 'Sort', exact: true })).toHaveValue('newest');
});
