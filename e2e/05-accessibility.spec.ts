import { ensureAdmin, expectNoA11yViolations, login, test } from './fixtures.js';

test.beforeEach(async ({ request }) => {
  await ensureAdmin(request);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`axe (${colorScheme})`, () => {
    test.use({ colorScheme });

    test('signed-out pages', async ({ page }) => {
      for (const path of ['/login', '/register', '/does-not-exist']) {
        await page.goto(path);
        await page.locator('#main').waitFor();
        await expectNoA11yViolations(page);
      }
    });

    test('signed-in pages', async ({ page }) => {
      await login(page);
      for (const path of ['/', '/library', '/settings']) {
        await page.goto(path);
        await page.locator('#main h1').waitFor();
        await expectNoA11yViolations(page);
      }
    });
  });
}
