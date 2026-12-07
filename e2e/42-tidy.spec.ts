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

test('tidy up: often used links are suggested for the cockpit', async ({ page }) => {
  const title = 'Tidy often used link';
  const created = await page.request.post('/api/bookmarks', {
    data: { url: `${FIXTURE_ORIGIN}/article?tidy=1`, title },
  });
  const { id } = (await created.json()) as { id: string };
  for (let i = 0; i < 5; i += 1) await page.request.post(`/api/bookmarks/${id}/opened`);

  await page.goto('/library');
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('menuitem', { name: 'Tidy up' }).click();
  await expect(page.getByRole('heading', { name: 'Tidy up', level: 1 })).toBeVisible();
  const cockpit = page.getByRole('region', { name: 'Used often – add to the cockpit?' });
  await expect(cockpit.getByText('opened 5 times, last on', { exact: false })).toBeVisible();
  // Counting just started on this server: nothing counts as unused yet.
  const catalog = page.getByRole('region', {
    name: 'Not used for a long time – move to the catalog?',
  });
  await expect(catalog.getByText('Nothing right now – everything is in use.')).toBeVisible();
  await expectNoA11yViolations(page);

  // "Add to cockpit" opens the placement dialog; here we decline the suggestion instead.
  await cockpit.getByRole('button', { name: `Add to cockpit: “${title}”` }).click();
  await expect(page.getByRole('dialog', { name: 'Add to cockpit' })).toBeVisible();
  await page.keyboard.press('Escape');
  await cockpit.getByRole('button', { name: `Don’t suggest: “${title}”` }).click();
  await expect(cockpit.getByRole('link', { name: new RegExp(`^${title}`) })).toBeHidden();

  // The period is a setting; 0 turns catalog suggestions off.
  await page.goto('/settings?section=bookmarks');
  const usage = page.getByRole('region', { name: 'Usage' });
  await usage
    .getByLabel('Suggest the catalog for bookmarks not opened for')
    .selectOption({ label: 'Never (off)' });
  await expect(page.getByText('Saved.').first()).toBeVisible();
  await page.goto('/tidy');
  await expect(catalog.getByText('Catalog suggestions are turned off.')).toBeVisible();
  await page.request.patch('/api/settings', { data: { catalogSuggestMonths: 6 } });
});

test('cleanup assistant: merge look-alike tags, with undo', async ({ page }) => {
  // Unique per attempt, so a retry does not see the tags of the first one.
  const stamp = String(Date.now());
  const target = `Cleanup ${stamp}`;
  const source = `cleanup-${stamp}`;
  for (const [n, tags] of [
    [1, [target]],
    [2, [target]],
    [3, [source]],
  ] as const) {
    await page.request.post('/api/bookmarks', {
      data: { url: `${FIXTURE_ORIGIN}/article?cleanup=${stamp}-${String(n)}`, tags },
    });
  }
  await page.goto('/tidy');
  const section = page.getByRole('region', { name: 'Tidy up tags and collections' });
  await expect(section.getByText(`#${source} (1) → #${target} (2)`)).toBeVisible();
  await expectNoA11yViolations(page);
  await section.getByRole('button', { name: `Merge into #${target}` }).click();
  await expect(page.getByText(`Merged into #${target}.`)).toBeVisible();
  await expect(section.getByText(`#${source} (1) → #${target} (2)`)).toBeHidden();

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Undone.', { exact: true })).toBeVisible();
  await expect(section.getByText(`#${source} (1) → #${target} (2)`)).toBeVisible();
});
