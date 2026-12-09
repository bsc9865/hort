import { ensureAdmin, expect, login, test } from './fixtures.js';

test.beforeEach(async ({ request }) => {
  await ensureAdmin(request);
});

test.describe('language', () => {
  test('switching to German translates the UI and persists', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Language').selectOption('de');
    await expect(page.getByRole('heading', { name: 'Bei Hort anmelden' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Bei Hort anmelden' })).toBeVisible();
    await expect(page.getByLabel('Passwort')).toBeVisible();
  });

  test('the language chosen in the settings stays after signing in again', async ({
    page,
    browser,
  }) => {
    await login(page);
    await page.goto('/settings?section=appearance');
    await page.getByLabel('Language').selectOption('de');
    await expect(page.getByRole('heading', { name: 'Einstellungen', level: 1 })).toBeVisible();
    // A fresh browser (nothing remembered there): the account brings German back.
    const context = await browser.newContext({ locale: 'en-US' });
    try {
      const other = await context.newPage();
      await login(other);
      await expect(other.locator('html')).toHaveAttribute('lang', 'de');
    } finally {
      // Back to English for the tests after this one (they share the account).
      await page.request.put('/api/settings/locale', { data: { locale: 'en' } });
      await context.close();
    }
  });

  test('the browser language is used by default', async ({ browser }) => {
    const context = await browser.newContext({ locale: 'de-DE' });
    const page = await context.newPage();
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Bei Hort anmelden' })).toBeVisible();
    await context.close();
  });
});

test.describe('theme', () => {
  test('follows the system preference by default', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/login');
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).not.toHaveClass(/dark/);
  });

  test('an explicit choice persists and applies before first paint', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await login(page);
    await page.getByRole('link', { name: 'Settings' }).click();
    await page.getByLabel('Dark').check();
    await expect(page.locator('html')).toHaveClass(/dark/);

    await page.goto('/settings', { waitUntil: 'commit' });
    await page.waitForLoadState('domcontentloaded');
    // theme-init.js runs synchronously in <head>, before the app bundle.
    expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(
      true,
    );
    await expect(page.getByLabel('Dark')).toBeChecked();

    await page.getByLabel('Light').check();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
  });
});
