import { ensureAdmin, expect, expectNoA11yViolations, login, test } from './fixtures.js';

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
});

test('settings are grouped in categories with their own address', async ({ page }) => {
  await page.getByRole('link', { name: 'Settings' }).click();
  const categories = page.getByRole('navigation', { name: 'Settings categories' });
  // Appearance first; only one category is shown at a time.
  await expect(categories.getByRole('link', { name: 'Appearance' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('region', { name: 'Appearance' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Import' })).toHaveCount(0);
  await expectNoA11yViolations(page);

  await categories.getByRole('link', { name: 'Import & export' }).click();
  await expect(page).toHaveURL(/section=data/);
  await expect(page.getByRole('region', { name: 'Import' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Export' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Appearance' })).toHaveCount(0);

  // The browser extension: how to get it and what to enter, with this server's address.
  await categories.getByRole('link', { name: 'Apps & devices' }).click();
  const extension = page.getByRole('region', { name: 'Browser extension' });
  await expect(extension.getByRole('link', { name: 'Create an API token' })).toBeVisible();
  await expect(extension.getByText(new URL(page.url()).origin)).toBeVisible();

  // Administrators get their own category.
  await categories.getByRole('link', { name: 'Administration' }).click();
  await expect(page.getByRole('region', { name: 'Backups' })).toBeVisible();

  // Older links to a section anchor open its category.
  await page.goto('/settings#api-tokens');
  await expect(page.getByRole('region', { name: 'API tokens' })).toBeVisible();
  await expect(categories.getByRole('link', { name: 'Security & API' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});
