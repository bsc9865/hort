import type { Page } from '@playwright/test';
import {
  FIXTURE_ORIGIN,
  ensureAdmin,
  expect,
  expectNoA11yViolations,
  login,
  openMoreOptions,
  test,
} from './fixtures.js';

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
});

/**
 * Creates a bookmark through the API (shares the page's session cookie). Points at the local
 * fixture site so the background metadata job never reaches the internet.
 */
async function createBookmark(page: Page, title: string): Promise<void> {
  const slug = title.toLowerCase().replaceAll(' ', '-');
  const res = await page.request.post('/api/bookmarks', {
    data: { url: `${FIXTURE_ORIGIN}/article?e2e=${slug}-${String(Date.now())}`, title },
  });
  expect(res.status()).toBe(201);
}

const list = (page: Page) => page.getByRole('list', { name: 'Bookmarks' });

test('edit a bookmark', async ({ page }) => {
  await createBookmark(page, 'Draft Title');
  await page.getByRole('link', { name: 'Library' }).click();

  const editButton = page.getByRole('button', { name: 'Edit: Draft Title' });
  await editButton.click();
  const dialog = page.getByRole('dialog', { name: 'Edit bookmark' });
  await expect(dialog.getByLabel('Title')).toHaveValue('Draft Title');

  await dialog.getByLabel('Title').fill('Final Title');
  await openMoreOptions(dialog);
  await dialog.getByLabel('Note').fill('Edited in E2E');
  await dialog.getByRole('button', { name: 'Save changes' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByText('Changes saved.')).toBeVisible();
  await expect(list(page).getByRole('link', { name: /^Final Title/ })).toBeVisible();
  await expect(list(page).getByRole('link', { name: /^Draft Title/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit: Final Title' })).toBeFocused();
});

test('move to trash and undo', async ({ page }) => {
  await createBookmark(page, 'Keep Me');
  await createBookmark(page, 'Trash Me');
  await page.getByRole('link', { name: 'Library' }).click();

  await page.getByRole('button', { name: 'Move to trash: Trash Me' }).click();
  await expect(list(page).getByRole('link', { name: /^Trash Me/ })).toHaveCount(0);
  // Focus moves to the next bookmark instead of getting lost.
  await expect(list(page).getByRole('link', { name: /^Keep Me/ })).toBeFocused();

  const toast = page.getByRole('status').filter({ hasText: 'Moved to trash.' });
  await expect(toast).toBeVisible();
  await toast.getByRole('button', { name: 'Undo' }).click();

  await expect(page.getByText('Bookmark restored.')).toBeVisible();
  await expect(list(page).getByRole('link', { name: /^Trash Me/ })).toBeVisible();
});

test('trashed bookmarks stay gone after a reload', async ({ page }) => {
  await createBookmark(page, 'Really Gone');
  await page.getByRole('link', { name: 'Library' }).click();
  await page.getByRole('button', { name: 'Move to trash: Really Gone' }).click();
  await expect(page.getByText('Moved to trash.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await expect(list(page).getByRole('link', { name: /^Really Gone/ })).toHaveCount(0);
});

test('edit and trash work with the keyboard', async ({ page }) => {
  await createBookmark(page, 'Keyboard Item');
  await page.getByRole('link', { name: 'Library' }).click();

  await page.getByRole('button', { name: 'Edit: Keyboard Item' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit bookmark' });
  await expect(dialog.getByLabel('Address (URL)')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Edit: Keyboard Item' })).toBeFocused();

  for (const name of ['Move to catalog', 'Add to cockpit', 'Move to trash']) {
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: `${name}: Keyboard Item` })).toBeFocused();
  }
  await page.keyboard.press('Enter');
  await expect(list(page).getByRole('link', { name: /^Keyboard Item/ })).toHaveCount(0);
});

test('edit dialog has no accessibility violations', async ({ page }) => {
  await createBookmark(page, 'Axe Check');
  await page.getByRole('link', { name: 'Library' }).click();
  await page.getByRole('button', { name: 'Edit: Axe Check' }).click();
  await expect(page.getByRole('dialog', { name: 'Edit bookmark' })).toBeVisible();
  await expectNoA11yViolations(page);
});

test('a click anywhere on an entry opens its link in a new tab', async ({ page, context }) => {
  await createBookmark(page, 'Click Anywhere');
  await page.getByRole('link', { name: 'Library' }).click();
  const entry = list(page).getByRole('listitem').filter({ hasText: 'Click Anywhere' });
  const opened = context.waitForEvent('page');
  // On the address line, not on the title.
  await entry
    .getByText(/127\.0\.0\.1/)
    .first()
    .click();
  const tab = await opened;
  expect(tab.url()).toContain('/article?e2e=click-anywhere');
  await tab.close();
  // Buttons inside keep their own job.
  await entry.getByRole('button', { name: 'Edit: Click Anywhere' }).click();
  await expect(page.getByRole('dialog', { name: 'Edit bookmark' })).toBeVisible();
});
