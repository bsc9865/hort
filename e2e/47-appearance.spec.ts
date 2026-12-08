import { ensureAdmin, expect, expectNoA11yViolations, login, test } from './fixtures.js';

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
});

test.afterEach(async ({ page }) => {
  await page.request.patch('/api/settings', { data: { customCss: '' } });
});

test('appearance: accent colors and more contrast stay accessible, custom CSS applies', async ({
  page,
}) => {
  await page.goto('/settings');
  const appearance = page.getByRole('region', { name: 'Appearance' });
  await appearance.getByLabel('Blue').check();
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'blue');
  await expectNoA11yViolations(page);

  await appearance.getByLabel('Dark').check();
  await appearance.getByLabel('More contrast').check();
  await expect(page.locator('html')).toHaveAttribute('data-contrast', 'more');
  await expectNoA11yViolations(page);

  // Kept across reloads, applied before the first paint.
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'blue');
  await appearance.getByLabel('Rose').check();
  await appearance.getByLabel('Light').check();
  await expectNoA11yViolations(page);

  // Own CSS is loaded as a stylesheet; ?nocss skips it.
  await appearance.getByText('Advanced', { exact: true }).click();
  await appearance.getByLabel('Custom CSS').fill('main { outline: 3px solid rgb(1, 2, 3); }');
  await appearance.getByRole('button', { name: 'Save CSS' }).click();
  await expect(page.getByText('CSS saved.')).toBeVisible();
  await expect(page.locator('main')).toHaveCSS('outline-color', 'rgb(1, 2, 3)');
  await page.goto('/settings?nocss');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await expect(page.locator('main')).not.toHaveCSS('outline-color', 'rgb(1, 2, 3)');
});
