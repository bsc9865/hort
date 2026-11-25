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

test('command palette runs actions, jumps to collections and finds bookmarks', async ({ page }) => {
  const res = await page.request.post('/api/collections', { data: { name: 'Palette Box' } });
  const { id } = (await res.json()) as { id: string };
  await page.request.post('/api/bookmarks', {
    data: { url: `${FIXTURE_ORIGIN}/article?palette=1`, title: 'Paletteworthy Article' },
  });

  // Ctrl+K works even while typing in the search field.
  await page.getByRole('searchbox', { name: 'Search bookmarks' }).focus();
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: 'Command palette' });
  const input = dialog.getByRole('combobox', { name: 'Command' });
  await expect(input).toBeFocused();
  await expect(dialog.getByRole('option', { name: 'Go to library' })).toBeVisible();
  await expectNoA11yViolations(page);

  await input.fill('trash');
  await expect(dialog.getByRole('option').first()).toHaveText(/Go to trash/);
  await input.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/view=trash/);

  await page.keyboard.press('Control+k');
  await input.fill('palette box');
  await dialog.getByRole('option', { name: /^Palette Box/ }).click();
  await expect(page).toHaveURL(new RegExp(`collection=${id}`));
  await expect(page.getByRole('heading', { name: 'Palette Box', level: 1 })).toBeVisible();

  await page.keyboard.press('Control+k');
  await input.fill('paletteworthy');
  await expect(dialog.getByRole('option', { name: /Paletteworthy Article/ })).toBeVisible();
  // The first bookmark entry is "search the library"; arrow keys move the selection.
  await expect(
    dialog.getByRole('option', { name: /Search library for “paletteworthy”/ }),
  ).toHaveAttribute('aria-selected', 'true');
  await input.press('Enter');
  await expect(page).toHaveURL(/q=paletteworthy/);

  // Escape closes; Ctrl+K toggles.
  await page.keyboard.press('Control+k');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Commands' }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // Actions with side effects: theme.
  await page.keyboard.press('Control+k');
  await input.fill('theme dark');
  await input.press('Enter');
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.keyboard.press('Control+k');
  await input.fill('theme system');
  await input.press('Enter');
});
