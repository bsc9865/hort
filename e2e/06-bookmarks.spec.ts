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

test('add a bookmark with a server-side preview', async ({ page }) => {
  const addButton = page.getByRole('button', { name: 'Add bookmark' });
  await addButton.click();

  const dialog = page.getByRole('dialog', { name: 'Add bookmark' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Address (URL)')).toBeFocused();

  await dialog.getByLabel('Address (URL)').fill(`${FIXTURE_ORIGIN}/article`);
  await expect(dialog.getByRole('status')).toHaveText('Preview loaded.');
  await expect(dialog.getByLabel('Title')).toHaveValue('A Fixture Article');
  // Description, note and the like wait behind "More options".
  await openMoreOptions(dialog);
  await expect(dialog.getByLabel('Description')).toHaveValue('Written for end-to-end tests');
  // Images come from Hort itself, never from the remote site.
  for (const src of await dialog
    .locator('img')
    .evaluateAll((imgs) => imgs.map((i) => i.getAttribute('src')))) {
    expect(src).toMatch(/^\/api\/assets\/[0-9a-f]{64}$/);
  }

  await dialog.getByLabel('Note').fill('Check the *details*');
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByText('Bookmark saved.')).toBeVisible();
  await expect(addButton).toBeFocused();

  await page.getByRole('link', { name: 'Library' }).click();
  const item = page
    .getByRole('list', { name: 'Bookmarks' })
    .getByRole('listitem')
    .filter({ hasText: 'A Fixture Article' })
    .first();
  await expect(item).toBeVisible();
  await expect(item.getByRole('link', { name: /^A Fixture Article/ })).toHaveAttribute(
    'href',
    `${FIXTURE_ORIGIN}/article`,
  );
  // The favicon arrives via the background job; the list polls until it is there.
  await expect(item.locator('img').first()).toHaveAttribute('src', /^\/api\/assets\//);
});

test('the keyboard shortcut N opens the dialog and Escape closes it', async ({ page }) => {
  await page.keyboard.press('n');
  const dialog = page.getByRole('dialog', { name: 'Add bookmark' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // Typing "n" in a text field must not open the dialog.
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByLabel('Language').focus();
  await page.keyboard.press('n');
  await expect(dialog).toBeHidden();
});

test('saving the same address again shows a hint', async ({ page }) => {
  for (let round = 0; round < 2; round++) {
    await page.getByRole('button', { name: 'Add bookmark' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add bookmark' });
    await dialog.getByLabel('Address (URL)').fill(`${FIXTURE_ORIGIN}/recipe?utm_source=newsletter`);
    if (round === 0) {
      await expect(dialog.getByLabel('Title')).toHaveValue('Pancake Recipe');
      await dialog.getByRole('button', { name: 'Save' }).click();
      await expect(dialog).toBeHidden();
    } else {
      await expect(dialog.getByRole('status')).toHaveText('You already saved this address.');
      // Instead of a second bookmark, the saved one can be completed.
      await dialog.getByRole('button', { name: 'Complete the saved bookmark' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByText('Saved bookmark completed.')).toBeVisible();
    }
  }
});

test('invalid addresses are rejected with a translated message', async ({ page }) => {
  await page.getByRole('button', { name: 'Add bookmark' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add bookmark' });
  await dialog.getByLabel('Address (URL)').fill('not a url');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByLabel('Address (URL)')).toHaveAccessibleDescription(
    'Please enter a valid web address (http or https).',
  );
  await expect(dialog).toBeVisible();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`axe (${colorScheme})`, () => {
    test.use({ colorScheme });

    test('add-bookmark dialog and library list', async ({ page }) => {
      await page.getByRole('button', { name: 'Add bookmark' }).click();
      const dialog = page.getByRole('dialog', { name: 'Add bookmark' });
      await dialog.getByLabel('Address (URL)').fill(`${FIXTURE_ORIGIN}/article`);
      await expect(dialog.getByLabel('Title')).toHaveValue('A Fixture Article');
      await expectNoA11yViolations(page);
      await page.keyboard.press('Escape');

      await page.getByRole('link', { name: 'Library' }).click();
      await page.getByRole('heading', { name: 'Library' }).waitFor();
      await expectNoA11yViolations(page);
    });
  });
}
