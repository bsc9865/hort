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

test('tag manager: nest, color, rename, merge with undo, delete', async ({ page }) => {
  for (const [title, tags] of [
    ['TM one', ['tm-js']],
    ['TM two', ['tm-javascript']],
    ['TM three', ['tm-react']],
  ] as const) {
    await page.request.post('/api/bookmarks', {
      data: { url: `${FIXTURE_ORIGIN}/article?tm=${encodeURIComponent(title)}`, title, tags },
    });
  }

  // Reachable from the library navigation.
  await page.goto('/library');
  await page.getByRole('button', { name: 'Tools' }).click();
  await page.getByRole('menuitem', { name: 'Tags', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tags', level: 1 })).toBeVisible();
  await page.getByLabel('Filter tags').fill('tm-');
  const list = page.getByRole('list', { name: /tags$/ });
  await expect(list.locator('[data-tag]')).toHaveCount(3);
  await expectNoA11yViolations(page);

  // Nest tm-react below tm-javascript and color it.
  await page.getByRole('button', { name: 'Edit tag tm-react' }).click();
  const editor = page.getByRole('dialog', { name: 'Edit tag' });
  await editor.getByLabel('Parent tag').selectOption({ label: 'tm-javascript' });
  await editor.getByRole('radio', { name: 'Blue' }).check();
  await expectNoA11yViolations(page);
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Tag “tm-react” saved.')).toBeVisible();
  await expect(page.locator('[data-tag="tm-javascript"] [data-tag="tm-react"]')).toBeVisible();

  // A tag search includes child tags.
  await page.goto(`/library?q=${encodeURIComponent('tag:tm-javascript')}`);
  await expect(page.getByRole('link', { name: /^TM two/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^TM three/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^TM one/ })).toBeHidden();

  // Renaming to an existing name offers the merge instead.
  await page.goto('/tags');
  await page.getByLabel('Filter tags').fill('tm-');
  await page.getByRole('button', { name: 'Edit tag tm-js', exact: true }).click();
  const rename = page.getByRole('dialog', { name: 'Edit tag' });
  await rename.getByLabel('Name').fill('TM-JavaScript');
  await rename.getByRole('button', { name: 'Save' }).click();
  await expect(rename.getByText('The tag “tm-javascript” already exists.')).toBeVisible();
  await rename.getByRole('button', { name: 'Merge into “tm-javascript”…' }).click();
  const merge = page.getByRole('dialog', { name: 'Merge tags' });
  await expect(merge.getByLabel('Merge into')).toHaveValue(/.+/);
  await merge.getByLabel('Merge into').selectOption({ label: 'tm-javascript (1 bookmark)' });
  await expect(merge.getByRole('listitem')).toHaveText(['tm-js']);
  await merge.getByRole('button', { name: 'Merge', exact: true }).click();
  await expect(
    page.getByText('Merged 1 tag into “tm-javascript” (1 bookmarks changed).'),
  ).toBeVisible();
  await expect(list.locator('[data-tag="tm-js"]')).toHaveCount(0);

  // Undo brings the tag back with its bookmark.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Restored 1 tag.')).toBeVisible();
  await expect(list.locator('[data-tag="tm-js"]')).toHaveCount(1);

  // Merge via the selection.
  await page.getByRole('checkbox', { name: 'Select tm-js' }).check();
  await page.getByRole('checkbox', { name: 'Select tm-javascript' }).check();
  await expect(page.getByText('2 tags selected')).toBeVisible();
  await page.getByRole('button', { name: 'Merge…' }).click();
  await merge.getByLabel('Merge into').selectOption({ label: 'tm-javascript (1 bookmark)' });
  await merge.getByRole('button', { name: 'Merge', exact: true }).click();
  await expect(list.locator('[data-tag="tm-js"]')).toHaveCount(0);
  await expect(list.locator('[data-tag="tm-javascript"]')).toContainText('2 bookmarks');

  // A new top-level tag, then delete one; the bookmark stays.
  await page.getByRole('button', { name: 'New tag' }).click();
  const create = page.getByRole('dialog', { name: 'New tag' });
  await create.getByLabel('Name').fill('tm-empty');
  await create.getByRole('button', { name: 'Create' }).click();
  await expect(list.locator('[data-tag="tm-empty"]')).toContainText('0 bookmarks');
  await page.getByRole('button', { name: 'Delete tag tm-react' }).click();
  await expect(page.getByText('Tag “tm-react” deleted and removed from 1 bookmark.')).toBeVisible();
  await expect(list.locator('[data-tag="tm-react"]')).toHaveCount(0);
  await page.goto(`/library?q=${encodeURIComponent('TM three')}`);
  await expect(page.getByRole('link', { name: /^TM three/ })).toBeVisible();
});
