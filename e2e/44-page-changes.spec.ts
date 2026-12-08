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

test('change detection: watch a page, see what changed, mark it seen', async ({ page }) => {
  // A fresh page per attempt, so a retry starts with the first version.
  const path = `/changing/p${String(Date.now())}`;
  const title = 'Watched Release Notes';
  const { id } = (await (
    await page.request.post('/api/bookmarks', { data: { url: `${FIXTURE_ORIGIN}${path}`, title } })
  ).json()) as { id: string };

  // Start watching in the edit dialog.
  await page.goto(`/library?q=${encodeURIComponent(`"${title}"`)}`);
  await page.getByRole('button', { name: `Edit: ${title}` }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit bookmark' });
  await openMoreOptions(dialog);
  await dialog.getByLabel('Watch the page for changes').check();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();

  // Baseline, then the page changes (the weekly check, run now).
  const check = () => page.request.post(`/api/bookmarks/${id}/changes/check`);
  expect((await check()).status()).toBe(200);
  await page.request.post(`${FIXTURE_ORIGIN}${path}/next`);
  expect((await check()).status()).toBe(200);

  await page.reload();
  const item = page.locator(`[data-bookmark-id="${id}"]`);
  await item.getByRole('button', { name: `Show changes: “${title}”` }).click();
  const changes = page.getByRole('dialog', { name: `What changed: “${title}”` });
  const diff = changes.getByRole('list', { name: 'Changes' });
  await expect(diff.getByText('Version two adds a dark mode.')).toBeVisible();
  await expect(diff.getByText('Version one is out.')).toBeVisible();
  await expectNoA11yViolations(page);
  await changes.getByRole('button', { name: 'Seen' }).click();
  await expect(changes).toBeHidden();
  await expect(item.getByRole('button', { name: `Show changes: “${title}”` })).toBeHidden();
});
