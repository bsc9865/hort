import type { Page } from '@playwright/test';
import {
  FIXTURE_ORIGIN,
  ensureAdmin,
  expect,
  expectNoA11yViolations,
  login,
  test,
} from './fixtures.js';

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
});

/** Saves a bookmark and moves it to the trash through the API; returns its id. */
async function trashed(page: Page, title: string) {
  const res = await page.request.post('/api/bookmarks', {
    data: { url: `${FIXTURE_ORIGIN}/article?trash=${encodeURIComponent(title)}`, title },
  });
  expect(res.status()).toBe(201);
  const { id } = (await res.json()) as { id: string };
  expect((await page.request.delete(`/api/bookmarks/${id}`)).status()).toBe(204);
  return id;
}

const entry = (page: Page, title: string) =>
  page.getByRole('list', { name: 'Bookmarks' }).getByRole('listitem').filter({ hasText: title });

test('restore from the trash, with undo', async ({ page }) => {
  await trashed(page, 'Restorable Item');
  await page.goto('/library');
  await page
    .getByRole('navigation', { name: 'Library views' })
    .getByRole('link', { name: 'Trash' })
    .click();
  await expect(page.getByRole('heading', { name: 'Trash', level: 1 })).toBeVisible();
  await expect(entry(page, 'Restorable Item').getByText(/^Moved to the trash /)).toBeVisible();

  await entry(page, 'Restorable Item')
    .getByRole('button', { name: 'Restore: Restorable Item' })
    .click();
  await expect(page.getByText('Restored.')).toBeVisible();
  await expect(entry(page, 'Restorable Item')).toHaveCount(0);

  // Undo puts it back into the trash.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(entry(page, 'Restorable Item')).toBeVisible();

  await entry(page, 'Restorable Item')
    .getByRole('button', { name: 'Restore: Restorable Item' })
    .click();
  await page.goto('/library');
  await expect(entry(page, 'Restorable Item')).toBeVisible();
});

test('delete one bookmark permanently after confirming', async ({ page }) => {
  const id = await trashed(page, 'Doomed Item');
  await page.goto('/library?view=trash');
  await entry(page, 'Doomed Item')
    .getByRole('button', { name: 'Delete permanently: Doomed Item' })
    .click();
  const question = page.getByRole('alert').filter({ hasText: 'Delete “Doomed Item” permanently?' });
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(entry(page, 'Doomed Item')).toBeVisible();

  await entry(page, 'Doomed Item')
    .getByRole('button', { name: 'Delete permanently: Doomed Item' })
    .click();
  await question.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(page.getByText('Deleted permanently.')).toBeVisible();
  await expect(entry(page, 'Doomed Item')).toHaveCount(0);
  expect((await page.request.get(`/api/bookmarks/${id}`)).status()).toBe(404);
});

test('retention setting and emptying the whole trash', async ({ page }) => {
  await trashed(page, 'Empty Me One');
  await trashed(page, 'Empty Me Two');

  await page.goto('/settings?section=bookmarks');
  const retention = page.getByLabel('Empty the trash automatically');
  await expect(retention).toHaveValue('30');
  await retention.selectOption({ label: 'After 7 days' });
  await expect(page.getByText('Saved.')).toBeVisible();
  await expectNoA11yViolations(page);

  await page.goto('/library?view=trash');
  await expect(
    page.getByText('Bookmarks in the trash are deleted for good after 7 days.'),
  ).toBeVisible();
  await expect(entry(page, 'Empty Me One').getByText(/deleted for good /)).toBeVisible();
  await expectNoA11yViolations(page);

  await page.getByRole('button', { name: 'Empty trash' }).click();
  const question = page.getByRole('alert').filter({ hasText: /permanently\? This cannot/ });
  await expect(question).toContainText(/Delete all \d+ bookmarks in the trash permanently\?/);
  await question.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(page.getByText(/bookmarks? deleted permanently\./)).toBeVisible();
  await expect(page.getByText('The trash is empty.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Empty trash' })).toHaveCount(0);

  // Restore the default for other tests.
  await page.request.patch('/api/settings', { data: { trashRetentionDays: 30 } });
});
