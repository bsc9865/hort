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

test('usage tracking: opening counts, shows up in the list and in search', async ({ page }) => {
  const title = 'Usage tracking target';
  await page.request.post('/api/bookmarks', {
    data: { url: `${FIXTURE_ORIGIN}/article?usage=1`, title },
  });

  await page.goto(`/library?q=${encodeURIComponent(`"${title}"`)}`);
  const item = page
    .getByRole('list', { name: 'Search results' })
    .getByRole('listitem')
    .filter({ hasText: title });
  for (let i = 0; i < 2; i += 1) {
    const popup = page.waitForEvent('popup');
    await item.getByRole('link', { name: new RegExp(`^${title}`) }).click();
    await (await popup).close();
  }

  // The count is kept on the server and is searchable.
  await expect(async () => {
    await page.goto(`/library?q=${encodeURIComponent(`"${title}" opens:2`)}`);
    await expect(item.getByText(/opened 2 times, last on/)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  await page.goto(`/library?q=${encodeURIComponent(`"${title}" is:unopened`)}`);
  await expect(page.getByText(/No bookmarks match/)).toBeVisible();

  // It can be turned off in the settings.
  await page.goto('/settings?section=bookmarks');
  const usage = page.getByRole('region', { name: 'Usage' });
  await expect(usage.getByLabel('Count when bookmarks are opened')).toBeChecked();
  await expectNoA11yViolations(page);
});
