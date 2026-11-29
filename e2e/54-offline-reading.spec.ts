import {
  FIXTURE_ORIGIN,
  ensureAdmin,
  expect,
  expectNoA11yViolations,
  login,
  test,
} from './fixtures.js';

test('pinned articles can be read offline and are deleted on sign-out', async ({
  page,
  context,
  request,
  consoleGuard,
}) => {
  // Archiving runs a real browser; allow for slow CI machines.
  test.setTimeout(150_000);
  // Requests fail while offline; the browser logs them.
  consoleGuard.allow(/ERR_INTERNET_DISCONNECTED|Failed to fetch|net::ERR|ApiRequestError: NETWORK/);
  await ensureAdmin(request);
  await login(page);
  const bookmark = (await (
    await page.request.post('/api/bookmarks', {
      data: { url: `${FIXTURE_ORIGIN}/long-read?offline=1`, title: 'Offline long read' },
    })
  ).json()) as { id: string };
  await page.request.patch(`/api/bookmarks/${bookmark.id}`, { data: { pinned: true } });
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

  // The worker must control the page.
  await page.goto('/settings');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  const section = page.getByRole('region', { name: 'Read offline' });
  await section.getByLabel('Keep for offline reading on this device').check();
  await expect(section.getByRole('status')).toHaveText(/\d+ articles? available offline/);
  await expectNoA11yViolations(page);

  await context.setOffline(true);
  await page.goto('/offline');
  await page.getByRole('link', { name: 'Offline long read' }).click();
  await expect(
    page.locator('.reader-content').getByText('Paragraph 3: archived pages'),
  ).toBeVisible();

  await context.setOffline(false);
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  expect(await page.evaluate(() => caches.has('hort-offline-v1'))).toBe(false);
});
