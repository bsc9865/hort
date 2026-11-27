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

test('smart lists: save a search, see live matches, edit the search, delete', async ({ page }) => {
  const save = (title: string, tags: string[]) =>
    page.request.post('/api/bookmarks', {
      data: { url: `${FIXTURE_ORIGIN}/article?sl=${encodeURIComponent(title)}`, title, tags },
    });
  await save('SL soup', ['sl-recipe']);
  await save('SL cake', ['sl-recipe', 'sl-dessert']);
  await save('SL news', ['sl-other']);

  // Save the current search as a smart list.
  await page.goto(`/library?q=${encodeURIComponent('tag:sl-recipe')}`);
  await page.getByRole('button', { name: 'Save as smart list' }).click();
  const create = page.getByRole('dialog', { name: 'New smart list' });
  await expect(create.getByLabel('Saved search')).toHaveValue('tag:sl-recipe');
  await create.getByLabel('Name').fill('SL Recipes');
  await expectNoA11yViolations(page);
  await create.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByText('Smart list created.')).toBeVisible();

  // It opens with the matches and shows up in the sidebar, marked as smart list.
  await expect(page.getByRole('heading', { name: 'SL Recipes', level: 1 })).toBeVisible();
  await expect(page.getByText('Smart list – shows every match of the search')).toBeVisible();
  await expect(page.getByRole('link', { name: /^SL soup/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^SL cake/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^SL news/ })).toBeHidden();
  const tree = page.getByRole('navigation', { name: 'Collections' });
  const entry = tree.getByRole('link', { name: /^SL Recipes/ });
  await expect(entry).toHaveAccessibleName(/SL Recipes.*Smart list.*2 bookmarks/);
  await expect(page.getByRole('button', { name: /^Share/ })).toBeHidden();
  await expectNoA11yViolations(page);

  // Live: a new matching bookmark appears without touching the list.
  await save('SL bread', ['sl-recipe']);
  await page.reload();
  await expect(page.getByRole('link', { name: /^SL bread/ })).toBeVisible();
  await expect(entry).toHaveAccessibleName(/3 bookmarks/);

  // Change the saved search.
  await page.getByRole('button', { name: 'Edit smart list' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit smart list' });
  await edit.getByLabel('Saved search').fill('tag:sl-dessert');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('link', { name: /^SL cake/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^SL soup/ })).toBeHidden();

  // Delete it; the bookmarks stay.
  await page.getByRole('button', { name: 'Edit smart list' }).click();
  await edit.getByRole('button', { name: 'Delete…' }).click();
  await expect(
    edit.getByText('Delete the smart list “SL Recipes”? The bookmarks stay in your library.'),
  ).toBeVisible();
  await edit.getByRole('button', { name: 'Yes, delete' }).click();
  await expect(tree.getByRole('link', { name: /SL Recipes/ })).toBeHidden();
  await page.goto(`/library?q=${encodeURIComponent('tag:sl-recipe')}`);
  await expect(page.getByRole('link', { name: /^SL cake/ })).toBeVisible();
});
