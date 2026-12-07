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

test('dead link checker marks broken links, filters them and has settings', async ({ page }) => {
  // The fixture site answers unknown paths with 404.
  const dead = (await (
    await page.request.post('/api/bookmarks', {
      data: { url: `${FIXTURE_ORIGIN}/gone-for-good`, title: 'Vanished Page' },
    })
  ).json()) as { id: string };
  const check = await page.request.post(`/api/bookmarks/${dead.id}/check`);
  expect(check.status()).toBe(200);

  await page.goto('/library');
  const item = page.locator(`[data-bookmark-id="${dead.id}"]`);
  await expect(item.getByText('Link broken (HTTP 404)')).toBeVisible();
  await expectNoA11yViolations(page);

  await item.getByRole('button', { name: 'Check link again: Vanished Page' }).click();
  await expect(page.getByText('The link is still broken.')).toBeVisible();

  // Filter: only broken links.
  await page.getByRole('button', { name: 'Filters' }).click();
  await page.getByRole('checkbox', { name: 'Broken links only' }).check();
  await expect(page).toHaveURL(/q=is%3Abroken/);
  const results = page.getByRole('list', { name: 'Search results' }).locator('[data-bookmark-id]');
  await expect(results.first()).toBeVisible();
  for (const text of await results.allInnerTexts()) expect(text).toContain('Link broken');

  // Settings: counts, switch, and a link to the list.
  await page.goto('/settings#link-check');
  const section = page.getByRole('region', { name: 'Dead links' });
  const summary = section.getByRole('definition').nth(1);
  await expect(summary).not.toHaveText('0');
  const toggle = section.getByRole('checkbox', { name: 'Check my links automatically' });
  await expect(toggle).toBeChecked();
  await expectNoA11yViolations(page);
  await toggle.uncheck();
  await expect(page.getByText('Setting saved.')).toBeVisible();
  await expect(section.getByRole('button', { name: 'Check all now' })).toBeHidden();
  await toggle.check();
  await expect(section.getByRole('button', { name: 'Check all now' })).toBeVisible();

  await section.getByRole('link', { name: 'Show broken links' }).click();
  await expect(page).toHaveURL(/q=is%3Abroken/);
  await expect(page.locator(`[data-bookmark-id="${dead.id}"]`)).toBeVisible();
});

test('a redirect can update the address; a dead link offers the archived copy', async ({
  page,
}) => {
  // Archiving runs a real browser; allow for slow CI machines.
  test.setTimeout(150_000);
  const moved = (await (
    await page.request.post('/api/bookmarks', {
      data: { url: `${FIXTURE_ORIGIN}/moved`, title: 'Moved Page' },
    })
  ).json()) as { id: string };
  await page.request.post(`/api/bookmarks/${moved.id}/check`);

  await page.goto('/library');
  const item = page.locator(`[data-bookmark-id="${moved.id}"]`);
  await expect(item.getByText(/article\?moved=1/)).toBeVisible();
  await item.getByRole('button', { name: 'Use new address for “Moved Page”' }).click();
  await expect(page.getByText('Address updated.')).toBeVisible();
  await expect(item.getByRole('link', { name: /^Moved Page/ })).toHaveAttribute(
    'href',
    `${FIXTURE_ORIGIN}/article?moved=1`,
  );
  await expect(item.getByText('Redirects')).toBeHidden();

  // Archived first, then the page disappears: the badge points to the copy.
  // A fresh page per attempt, so a retry starts with a live page again.
  const pagePath = `/vanishing/p${String(Date.now())}`;
  const vanishing = (await (
    await page.request.post('/api/bookmarks', {
      data: { url: `${FIXTURE_ORIGIN}${pagePath}`, title: 'Vanishing Page' },
    })
  ).json()) as { id: string };
  await page.request.post(`/api/bookmarks/${vanishing.id}/archive`);
  await expect
    .poll(
      async () =>
        (
          (await (await page.request.get(`/api/bookmarks/${vanishing.id}/snapshots`)).json()) as {
            archive: { state: string } | null;
          }
        ).archive?.state,
      { timeout: 90_000 },
    )
    .toBe('done');
  await page.request.post(`${FIXTURE_ORIGIN}${pagePath}/off`);
  await page.request.post(`/api/bookmarks/${vanishing.id}/check`);
  await page.goto('/library');
  const dead = page.locator(`[data-bookmark-id="${vanishing.id}"]`);
  await expect(dead.getByText('Link broken (HTTP 404)')).toBeVisible();
  await expectNoA11yViolations(page);
  await dead.getByRole('link', { name: 'Open archived copy of “Vanishing Page”' }).click();
  await expect(page).toHaveURL(new RegExp(`/archive/${vanishing.id}`));
});

test('dead links without an own copy can point to the Wayback Machine (opt-in)', async ({
  page,
}) => {
  await page.goto('/settings#link-check');
  const section = page.getByRole('region', { name: 'Dead links' });
  const toggle = section.getByLabel('Look up dead links at the Wayback Machine');
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(page.getByText('Setting saved.').first()).toBeVisible();

  const { id } = (await (
    await page.request.post('/api/bookmarks', {
      data: {
        url: `${FIXTURE_ORIGIN}/gone-but-archived-${String(Date.now())}`,
        title: 'Lost Page',
      },
    })
  ).json()) as { id: string };
  await page.request.post(`/api/bookmarks/${id}/check`);
  const item = page.locator(`[data-bookmark-id="${id}"]`);
  await expect(async () => {
    await page.goto('/library');
    await expect(
      item.getByRole('link', { name: 'Copy at archive.org: “Lost Page”' }),
    ).toHaveAttribute('href', /^https:\/\/web\.archive\.org\/web\/2020\//, { timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await expectNoA11yViolations(page);
  await page.request.patch('/api/settings', { data: { waybackLookup: false } });
});
