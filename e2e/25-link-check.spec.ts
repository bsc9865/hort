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

test('dead link checker marks broken links, filters them and has settings', async ({ page }) => {
  // The fixture site answers unknown paths with 404.
  const dead = (await (
    await page.request.post('/api/bookmarks', {
      data: { url: `${FIXTURE_ORIGIN}/gone-for-good`, title: 'Vanished Page' },
    })
  ).json()) as { id: string };
  const check = await page.request.post(`/api/bookmarks/${dead.id}/check`);
  expect(check.status()).toBe(200);

  await page.goto('/library');
  const item = page.locator(`[data-bookmark-id="${dead.id}"]`);
  await expect(item.getByText('Link broken (HTTP 404)')).toBeVisible();
  await expectNoA11yViolations(page);

  await item.getByRole('button', { name: 'Check link again: Vanished Page' }).click();
  await expect(page.getByText('The link is still broken.')).toBeVisible();

  // Filter: only broken links.
  await page.getByRole('checkbox', { name: 'Broken links only' }).check();
  await expect(page).toHaveURL(/q=is%3Abroken/);
  const results = page.getByRole('list', { name: 'Search results' }).locator('[data-bookmark-id]');
  await expect(results.first()).toBeVisible();
  for (const text of await results.allInnerTexts()) expect(text).toContain('Link broken');

  // Settings: counts, switch, and a link to the list.
  await page.goto('/settings#link-check');
  const section = page.getByRole('region', { name: 'Dead links' });
  const summary = section.getByRole('definition').nth(1);
  await expect(summary).not.toHaveText('0');
  const toggle = section.getByRole('checkbox', { name: 'Check my links automatically' });
  await expect(toggle).toBeChecked();
  await expectNoA11yViolations(page);
  await toggle.uncheck();
  await expect(page.getByText('Setting saved.')).toBeVisible();
  await expect(section.getByRole('button', { name: 'Check all now' })).toBeHidden();
  await toggle.check();
  await expect(section.getByRole('button', { name: 'Check all now' })).toBeVisible();

  await section.getByRole('link', { name: 'Show broken links' }).click();
  await expect(page).toHaveURL(/q=is%3Abroken/);
  await expect(page.locator(`[data-bookmark-id="${dead.id}"]`)).toBeVisible();
});
