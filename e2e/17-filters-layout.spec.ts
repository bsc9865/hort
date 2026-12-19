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

async function seed(page: Page) {
  const save = async (title: string, tags: string[], extra: Record<string, unknown> = {}) => {
    const res = await page.request.post('/api/bookmarks', {
      data: { url: `${FIXTURE_ORIGIN}/article?filters=${title}`, title, tags },
    });
    expect(res.status()).toBe(201);
    const { id } = (await res.json()) as { id: string };
    if (Object.keys(extra).length > 0)
      await page.request.patch(`/api/bookmarks/${id}`, { data: extra });
  };
  await save('Filter Alpha', ['filtertag']);
  await save('Filter Beta', ['filtertag'], { readState: 'read', pinned: true });
  await save('Filter Gamma', ['othertag']);
}

const results = (page: Page) => page.getByRole('list', { name: 'Search results' });
const searchBox = (page: Page) => page.getByRole('searchbox', { name: 'Search bookmarks' });

test('filters write search operators and combine', async ({ page }) => {
  await seed(page);
  await page.goto('/library');
  // Collapsed until asked for (ADR 0091).
  const filters = page.getByRole('region', { name: 'Filters' });
  await expect(filters).toBeHidden();
  await page.getByRole('button', { name: 'Filters' }).click();

  await filters.getByLabel('Tag').selectOption({ label: 'filtertag (2)' });
  await expect(searchBox(page)).toHaveValue('tag:filtertag');
  await expect(results(page).getByRole('link', { name: /^Filter/ })).toHaveCount(2);

  await filters.getByLabel('Read state').selectOption({ label: 'Read' });
  await expect(searchBox(page)).toHaveValue('tag:filtertag is:read');
  await expect(results(page).getByRole('link', { name: /^Filter/ })).toHaveText([/Filter Beta/]);

  await filters.getByLabel('Read state').selectOption({ label: 'Any' });
  await filters.getByLabel('Pinned only').check();
  await expect(searchBox(page)).toHaveValue('tag:filtertag is:pinned');
  await expect(results(page).getByRole('link', { name: /^Filter/ })).toHaveText([/Filter Beta/]);

  await filters.getByLabel('Type').selectOption({ label: 'Link' });
  await filters.getByLabel('Website').fill('127.0.0.1');
  await filters.getByLabel('Website').press('Enter');
  await expect(searchBox(page)).toHaveValue('tag:filtertag is:pinned type:link site:127.0.0.1');
  await expect(results(page).getByRole('link', { name: /^Filter/ })).toHaveText([/Filter Beta/]);

  // The "until" field is inclusive: it writes the day after as before:.
  await filters.getByLabel('Saved until').fill('2000-01-31');
  await expect(searchBox(page)).toHaveValue(/before:2000-02-01$/);
  await expect(page.getByText(/^No bookmarks match/)).toBeVisible();
  await expectNoA11yViolations(page);

  await filters.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
});

test('filters inside a collection keep the collection', async ({ page }) => {
  // A unique name: a retry must not find the collection of the first attempt as well.
  const name = `Filter Box ${String(Date.now())}`;
  const res = await page.request.post('/api/collections', { data: { name } });
  const { id } = (await res.json()) as { id: string };
  await page.request.post('/api/bookmarks', {
    data: {
      url: `${FIXTURE_ORIGIN}/article?filters=boxed`,
      title: 'Boxed Item',
      tags: ['filtertag'],
      collectionIds: [id],
    },
  });
  await page.goto(`/library?collection=${id}`);
  await page.getByRole('button', { name: 'Filters' }).click();
  await page.getByRole('region', { name: 'Filters' }).getByLabel('Tag').selectOption('filtertag');
  await expect(searchBox(page)).toHaveValue(`in:"${name}" tag:filtertag`);
  await expect(results(page).getByRole('link', { name: /^Boxed Item/ })).toBeVisible();
  await expect(results(page).getByRole('link', { name: /^Filter Alpha/ })).toHaveCount(0);
});

test('card layout is remembered', async ({ page }) => {
  await seed(page);
  await page.goto('/library');
  const layout = page.getByRole('group', { name: 'Layout' });
  await expect(layout.getByRole('button', { name: 'List' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await layout.getByRole('button', { name: 'Cards' }).click();
  await expect(layout.getByRole('button', { name: 'Cards' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('list', { name: 'Bookmarks' })).toHaveClass(/grid/);
  await expectNoA11yViolations(page);

  await page.reload();
  await expect(
    page.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'Cards' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'List' }).click();
});
