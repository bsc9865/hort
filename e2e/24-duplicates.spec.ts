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

test('duplicate finder merges copies of an address into one bookmark', async ({ page }) => {
  // The shared E2E database may hold duplicates from other tests: merge those first.
  const save = async (url: string, data: Record<string, unknown>) =>
    (await (await page.request.post('/api/bookmarks', { data: { url, ...data } })).json()) as {
      id: string;
    };
  const base = `${FIXTURE_ORIGIN}/article?dupe=1`;
  await save(base, { title: 'Dupe Original', tags: ['dupe-one'] });
  await save(`${base}&utm_source=newsletter#comments`, {
    title: 'Dupe Copy',
    tags: ['dupe-two'],
    note: 'Copy note',
  });
  await save(`${FIXTURE_ORIGIN}/article?dupe=2`, { title: 'Dupe Pair A' });
  await save(`${FIXTURE_ORIGIN}/article?dupe=2#x`, { title: 'Dupe Pair B' });

  await page.goto('/library');
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('menuitem', { name: 'Duplicates' }).click();
  await expect(page.getByRole('heading', { name: 'Duplicates', level: 1 })).toBeVisible();

  const group = page.getByRole('region', { name: /article\?dupe=1/ });
  await expect(group.getByText('2 copies')).toBeVisible();
  // The suggestion (the copy has a note) is preselected; keep the original instead.
  await expect(group.getByRole('radio', { name: 'Keep: Dupe Copy' })).toBeChecked();
  await group.getByRole('radio', { name: 'Keep: Dupe Original' }).check();
  await expectNoA11yViolations(page);

  await group.getByRole('button', { name: /^Merge 2 copies of/ }).click();
  await expect(page.getByText('Merged 1 copy; it is in the trash.')).toBeVisible();
  await expect(group).toBeHidden();

  const found = (await (
    await page.request.get(`/api/bookmarks/lookup?url=${encodeURIComponent(base)}`)
  ).json()) as { bookmark: { title: string; tags: string[]; note: string } };
  expect(found.bookmark.title).toBe('Dupe Original');
  expect(found.bookmark.tags).toEqual(expect.arrayContaining(['dupe-one', 'dupe-two']));
  expect(found.bookmark.note).toBe('Copy note');

  // Everything else at once, as suggested.
  const remaining = page.getByRole('region', { name: /article\?dupe=2/ });
  await expect(remaining).toBeVisible();
  const mergeAll = page.getByRole('button', { name: 'Merge all as suggested' });
  if (await mergeAll.isVisible()) {
    await mergeAll.click();
    await page
      .getByRole('dialog', { name: /^Merge all \d+ groups\?$/ })
      .getByRole('button', { name: 'Merge all' })
      .click();
    await expect(page.getByText(/^Merged \d+ groups?\.$/)).toBeVisible();
  } else {
    await remaining.getByRole('button', { name: /^Merge 2 copies of/ }).click();
  }
  await expect(page.getByText('No duplicates found.')).toBeVisible();

  // The command palette leads here too.
  await page.goto('/library');
  // Wait for the app shell, so the shortcut listener is in place.
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByRole('combobox', { name: 'Command' }).fill('duplicates');
  await palette.getByRole('option', { name: 'Find duplicates' }).click();
  await expect(page).toHaveURL(/\/duplicates$/);
});
