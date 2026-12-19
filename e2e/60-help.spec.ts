import type { Page } from '@playwright/test';
import { ensureAdmin, expect, expectNoA11yViolations, login, test } from './fixtures.js';

/** The page is not locked: a long page moves when scrolled. */
async function expectScrolls(page: Page) {
  await expect(page.locator('html')).not.toHaveClass(/overflow-hidden/);
  await page.mouse.wheel(0, 600);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
}

test.beforeEach(async ({ request, page }) => {
  await ensureAdmin(request);
  await login(page);
});

test('the guides are part of the app: contents, chapters, links and search (ADR 0104)', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Cockpit' })).toBeVisible();
  // "?" opens the help from anywhere.
  await page.keyboard.press('Shift+?');
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Help' })).toBeVisible();
  const contents = page.getByRole('navigation', { name: 'Contents' });
  await expect(contents.getByRole('link', { name: '3. The cockpit' })).toBeVisible();
  await expectNoA11yViolations(page);

  await contents.getByRole('link', { name: '3. The cockpit' }).click();
  await expect(page).toHaveURL(/section=3-the-cockpit/);
  await expect(page.getByRole('heading', { level: 2, name: '3. The cockpit' })).toBeVisible();
  // Key caps and tables render as such.
  await expect(page.locator('article kbd').first()).toBeVisible();

  // Links between chapters stay in the app.
  await contents.getByRole('link', { name: '15. Keyboard shortcuts' }).click();
  await expect(page.locator('article table').first()).toBeVisible();
  await expectNoA11yViolations(page);

  // Search the guide.
  await page.getByRole('searchbox', { name: 'Search the guide' }).fill('opds e-reader');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: /sections? for “opds e-reader”/ })).toBeVisible();
  await page.getByRole('article').getByRole('link').first().click();
  await expect(page).toHaveURL(/section=/);

  // Administrators also get their guide.
  await page.getByRole('link', { name: 'Administrator guide' }).click();
  await expect(page).toHaveURL(/doc=admin/);
  await expect(contents.getByRole('link').first()).toBeVisible();

  // The command palette knows the way, too.
  await page.goto('/library');
  await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible();
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByRole('combobox').fill('Open help');
  await palette.getByRole('option', { name: 'Open help', exact: true }).click();
  await expect(page).toHaveURL(/\/help$/);
});

test('a ? next to a setting opens its part of the guide in a side panel (ADR 0104)', async ({
  page,
}) => {
  await page.goto('/settings?section=data');
  await page.getByRole('button', { name: 'Help: Import', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Help: Import' });
  await expect(panel.getByRole('heading', { name: 'Import (Settings → Import)' })).toBeVisible();
  await expectNoA11yViolations(page);
  // Esc closes it, and you are where you were.
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page).toHaveURL(/section=data/);

  // The category has one too; "Open in the guide" goes to the full chapter.
  await page.getByRole('button', { name: 'Help: Import & export' }).click();
  const category = page.getByRole('dialog', { name: 'Help: Import & export' });
  await category.getByRole('link', { name: 'Open in the guide' }).click();
  await expect(category).toBeHidden();
  await expect(page).toHaveURL(/\/help\?.*section=13-your-data-import-and-export/);
  // The guide – and every page after it – still scrolls (issue #5: the panel's scroll lock
  // stayed behind when following a link out of it).
  await expectScrolls(page);
  await page.goto('/library');
  await expect(page.locator('html')).not.toHaveClass(/overflow-hidden/);

  // Pages have theirs next to the title.
  await page.goto('/library');
  await page.getByRole('button', { name: 'Help: Library' }).click();
  await expect(
    page
      .getByRole('dialog', { name: 'Help: Library' })
      .getByRole('heading', { name: '4. The library' }),
  ).toBeVisible();
});

test('leaving through a link in the side panel keeps every page scrollable (issue #5)', async ({
  page,
}) => {
  // The help page has been open before: following a link from the panel then switches pages
  // before the panel has closed – which used to leave the panel's scroll lock behind.
  await page.goto('/help');
  await expect(page.getByRole('heading', { level: 1, name: 'Help' })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Library' })
    .click();
  await page.getByRole('button', { name: 'Help: Library' }).click();
  await page
    .getByRole('dialog', { name: 'Help: Library' })
    .getByRole('link', { name: 'Open in the guide' })
    .click();
  await expect(page).toHaveURL(/section=4-the-library/);
  await expectScrolls(page);
});
