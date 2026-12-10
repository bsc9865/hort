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

test('archives a page and shows reader view, archived page and screenshot', async ({
  page,
  consoleGuard,
}) => {
  // Playwright's own helper scripts are refused inside the sandboxed archive frame – the
  // sandbox working as intended. The stored page itself contains no scripts (checked below).
  // Archiving runs a real browser; allow for slow CI machines.
  test.setTimeout(150_000);
  consoleGuard.allow(/Blocked script execution in '.*\/api\/snapshots\/.*sandboxed/);
  const bookmark = (await (
    await page.request.post('/api/bookmarks', {
      data: { url: `${FIXTURE_ORIGIN}/article?archive=1`, title: 'Archive Me' },
    })
  ).json()) as { id: string; archive: unknown };
  // Automatic archiving is off in the test instance; nothing queued yet.
  expect(bookmark.archive).toBeNull();

  await page.goto('/library');
  const item = page.locator(`[data-bookmark-id="${bookmark.id}"]`);
  await item.getByRole('link', { name: 'Page copy: Archive Me' }).click();
  await expect(
    page.getByRole('heading', { name: 'Page copy: Archive Me', level: 1 }),
  ).toBeVisible();
  await expect(page.getByText('This bookmark has not been archived yet.')).toBeVisible();

  await page.getByRole('button', { name: 'Archive now' }).click();
  await expect(page.getByText('Archiving started.')).toBeVisible();
  const views = page.getByRole('group', { name: 'Archive views' });
  // The first capture starts Chromium; slow CI machines need a while.
  await expect(views).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText(/^Archived on /)).toBeVisible();

  const listed = (await (
    await page.request.get(`/api/bookmarks/${bookmark.id}/snapshots`)
  ).json()) as {
    items: { kind: string; url: string }[];
  };
  const stored = await (
    await page.request.get(listed.items.find((i) => i.kind === 'html')?.url ?? '')
  ).text();
  expect(stored).not.toMatch(/<script/i);

  // The archived page: a sandboxed frame with the inlined copy.
  await views.getByRole('button', { name: 'Archived page' }).click();
  const frame = page.frameLocator('iframe[title="Archived copy of Archive Me"]');
  await expect(frame.getByRole('heading', { name: 'A Fixture Article' })).toBeVisible();
  await expect(page.locator('iframe')).toHaveAttribute(
    'sandbox',
    'allow-popups allow-popups-to-escape-sandbox',
  );

  // Checked without the frame: axe cannot (and must not) inject itself into the sandbox, and
  // archived pages are not Hort's markup.
  await views.getByRole('button', { name: 'Screenshot' }).click();
  await expect(page.getByRole('img', { name: 'Screenshot of Archive Me' })).toBeVisible();
  await expectNoA11yViolations(page);

  // The list shows the badge.
  await page.goto('/library');
  await expect(item.getByRole('link', { name: 'Copy saved: Archive Me' })).toBeVisible();

  // Settings: status and the switches.
  await page.goto('/settings#archive-settings');
  const section = page.getByRole('region', { name: 'Archive' });
  await expect(
    section.getByRole('checkbox', { name: 'Archive new bookmarks automatically' }),
  ).not.toBeChecked();
  await expect(section.getByText(/^Space used: /)).toBeVisible();
  await expectNoA11yViolations(page);
});
