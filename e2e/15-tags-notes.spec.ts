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

test('tags with suggestions, Markdown note, and tag links to the search', async ({ page }) => {
  // An existing tag to be suggested.
  const seed = await page.request.post('/api/bookmarks', {
    data: {
      url: `${FIXTURE_ORIGIN}/article?tags=seed`,
      title: 'Seed',
      tags: ['kurzwelle', 'kabel'],
    },
  });
  expect(seed.status()).toBe(201);

  await page.goto('/library');
  await page.getByRole('button', { name: 'Add bookmark' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add bookmark' });
  await dialog.getByLabel('Address (URL)').fill(`${FIXTURE_ORIGIN}/article?tags=new`);
  await dialog.getByLabel('Title').fill('Tagged Article');

  const tags = dialog.getByRole('combobox', { name: 'Tags' });
  await tags.fill('kurz');
  const option = dialog.getByRole('option', { name: /kurzwelle/ });
  await expect(option).toBeVisible();
  await expectNoA11yViolations(page);
  await tags.press('ArrowDown');
  await expect(option).toHaveAttribute('aria-selected', 'true');
  await tags.press('Enter');
  await tags.pressSequentially('ham radio,');
  const chips = dialog.getByRole('list', { name: 'Selected tags' }).getByRole('listitem');
  await expect(chips).toHaveText([/kurzwelle/, /ham radio/]);

  // Escape closes the suggestions, not the dialog.
  await tags.fill('k');
  // Selected tags are not offered again: only "kabel" remains.
  await expect(dialog.getByRole('listbox').getByRole('option')).toHaveText([/^kabel/]);
  await tags.press('Escape');
  await expect(dialog).toBeVisible();
  await tags.fill('');

  await openMoreOptions(dialog);
  await dialog
    .getByLabel('Note')
    .fill('Read the **manual** at https://example.org/manual\n\n- first\n- second');
  await dialog.getByText('Preview', { exact: true }).click();
  await expect(dialog.locator('strong', { hasText: 'manual' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();

  const item = page
    .getByRole('list', { name: 'Bookmarks' })
    .getByRole('listitem')
    .filter({ hasText: 'Tagged Article' });
  await expect(item.getByRole('list', { name: 'Tags' }).getByRole('link')).toHaveText([
    '#ham radio',
    '#kurzwelle',
  ]);
  await item.getByText('Show note').click();
  await expect(item.getByRole('link', { name: 'https://example.org/manual' })).toHaveAttribute(
    'href',
    'https://example.org/manual',
  );
  await expect(item.locator('ul.list-disc li')).toHaveText(['first', 'second']);
  await expectNoA11yViolations(page);

  // A tag chip opens the search for that tag (quoted because of the space).
  await item.getByRole('link', { name: /^#ham radio/ }).click();
  await expect(page.getByRole('searchbox', { name: 'Search bookmarks' })).toHaveValue(
    'tag:"ham radio"',
  );
  await expect(
    page
      .getByRole('list', { name: 'Search results' })
      .getByRole('link', { name: /^Tagged Article/ }),
  ).toBeVisible();

  // Removing a tag while editing.
  await page.goto('/library');
  await item.getByRole('button', { name: 'Edit: Tagged Article' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit bookmark' });
  await edit.getByRole('button', { name: 'Remove tag ham radio' }).click();
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(edit).toBeHidden();
  await expect(item.getByRole('list', { name: 'Tags' }).getByRole('link')).toHaveText([
    '#kurzwelle',
  ]);
});
