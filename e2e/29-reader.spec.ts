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

test('reader view with typography settings, progress and read state', async ({ page }) => {
  // Archiving runs a real browser; allow for slow CI machines.
  test.setTimeout(150_000);
  const bookmark = (await (
    await page.request.post('/api/bookmarks', { data: { url: `${FIXTURE_ORIGIN}/long-read` } })
  ).json()) as { id: string };
  await page.request.post(`/api/bookmarks/${bookmark.id}/archive`);
  await expect
    .poll(
      async () =>
        (
          (await (await page.request.get(`/api/bookmarks/${bookmark.id}/snapshots`)).json()) as {
            archive: { state: string } | null;
          }
        ).archive?.state,
      { timeout: 90_000 },
    )
    .toBe('done');

  // From the library: "Read" opens the reader view.
  await page.goto('/library');
  await page
    .locator(`[data-bookmark-id="${bookmark.id}"]`)
    .getByRole('link', { name: /^Reader view: / })
    .click();
  await expect(page.getByRole('heading', { name: 'The Long Read', level: 1 })).toBeVisible();
  await expect(page.getByText('Paragraph 40: archived pages stay readable')).toBeVisible();
  await expect(page.getByText('Footer links')).toBeHidden();
  await expect(page.getByText(/min read/)).toBeVisible();
  await expectNoA11yViolations(page);

  // Display settings are stored on the server and survive a reload.
  const content = page.locator('main');
  await page.getByRole('button', { name: 'Display' }).click();
  const panel = page.getByRole('group', { name: 'Reader display' });
  await panel.getByRole('button', { name: 'Larger text' }).click();
  await panel.getByRole('button', { name: 'Larger text' }).click();
  await expect(panel.getByText('21 px')).toBeVisible();
  await panel.getByRole('radio', { name: 'Sepia' }).click();
  await panel.getByRole('radio', { name: 'Sans-serif' }).click();
  await expectNoA11yViolations(page);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page.getByRole('button', { name: 'Display' })).toBeFocused();
  await expect(content).toHaveCSS('font-size', '21px');
  await expect
    .poll(async () => (await (await page.request.get('/api/settings')).json()) as object)
    .toMatchObject({ readerFontSize: 21, readerTheme: 'sepia', readerFont: 'sans' });
  await page.reload();
  await expect(content).toHaveCSS('font-size', '21px');
  await expect(page.locator('.reader')).toHaveClass(/reader-sepia/);

  // Scrolling to the end marks it as read; the position is saved.
  await page.mouse.wheel(0, 100_000);
  await expect(page.getByText('You reached the end – marked as read.')).toBeVisible();
  await page.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'Mark as unread' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'E-book (EPUB)' })).toHaveAttribute(
    'href',
    `/api/bookmarks/${bookmark.id}/epub`,
  );
  await expect(page.getByRole('progressbar', { name: 'Reading progress' })).toHaveAttribute(
    'aria-valuenow',
    '100',
  );
  await expect
    .poll(async () => {
      const b = (await (await page.request.get(`/api/bookmarks/${bookmark.id}`)).json()) as {
        readState: string;
        readProgress: number | null;
      };
      return [b.readState, (b.readProgress ?? 0) > 0.9];
    })
    .toEqual(['read', true]);

  await page.getByRole('menuitem', { name: 'Mark as unread' }).click();
  await expect(page.getByText('Marked as unread.')).toBeVisible();

  // The archived text is searchable, with an excerpt.
  await page.goto(`/library?q=${encodeURIComponent('disappears archive:only')}`);
  const hit = page.locator(`[data-bookmark-id="${bookmark.id}"]`);
  await expect(hit.getByText('In the archived page:')).toBeVisible();
  await expect(hit.locator('mark').filter({ hasText: 'disappears' }).first()).toBeVisible();

  // Back to the defaults for the other tests.
  await page.request.patch('/api/settings', {
    data: { readerFontSize: 19, readerTheme: 'auto', readerFont: 'serif' },
  });
});
