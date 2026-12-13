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

test('bookmarklet saves the current page from a popup', async ({ page, context }) => {
  await page.goto('/settings?section=apps');
  const section = page.getByRole('region', { name: 'Bookmarklet' });
  await section.getByText('Show the code (for a bookmark made by hand)').click();
  const code = await section.getByLabel('Or create a bookmark with this address').inputValue();
  await expect(section.getByRole('link', { name: 'Save to Hort' })).toHaveAttribute('href', code);
  expect(code).toMatch(/^javascript:/);
  await expectNoA11yViolations(page);

  await page.goto(`${FIXTURE_ORIGIN}/save-me`);
  const popupPromise = context.waitForEvent('page');
  await page.evaluate(code.replace(/^javascript:/, ''));
  const popup = await popupPromise;
  await expect(popup.getByRole('heading', { name: 'Save to Hort' })).toBeVisible();
  await expect(popup.getByLabel('Address (URL)')).toHaveValue(`${FIXTURE_ORIGIN}/save-me`);
  await expect(popup.getByLabel('Title')).toHaveValue('Bookmarklet Target');
  await openMoreOptions(popup.locator('form'));
  await expect(popup.getByLabel('Description')).toHaveValue('Saved with the bookmarklet');
  await expectNoA11yViolations(popup);

  const closed = popup.waitForEvent('close');
  await popup.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(popup.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  await closed;

  const lookup = await page.request.get(
    `/api/bookmarks/lookup?url=${encodeURIComponent(`${FIXTURE_ORIGIN}/save-me`)}`,
  );
  expect(((await lookup.json()) as { bookmark: { title: string } | null }).bookmark?.title).toBe(
    'Bookmarklet Target',
  );
});

test('save page asks signed-out users to sign in first', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`/save?url=${encodeURIComponent(`${FIXTURE_ORIGIN}/recipe`)}`);
  await expect(page).toHaveURL(/\/login\?redirect=/);
  await page.getByLabel('Email').fill('admin@example.org');
  await page.getByLabel('Password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Save to Hort' })).toBeVisible();
  await expect(page.getByLabel('Address (URL)')).toHaveValue(`${FIXTURE_ORIGIN}/recipe`);
  await context.close();
});

test('API tokens are created once, work and can be revoked', async ({ page, playwright }) => {
  await page.goto('/settings?section=security');
  const section = page.getByRole('region', { name: 'API tokens' });
  await section.getByLabel('Name').fill('E2E script');
  await section.getByLabel('Access').selectOption('read');
  await section.getByRole('button', { name: 'Create token' }).click();
  const token = await section.getByLabel('New token').inputValue();
  expect(token).toMatch(/^hort_/);
  await expectNoA11yViolations(page);
  await section.getByRole('button', { name: 'Done' }).click();
  await expect(section.getByLabel('New token')).toHaveCount(0);
  await expect(section.getByText(/E2E script/)).toBeVisible();

  const api = await playwright.request.newContext({
    baseURL: new URL(page.url()).origin,
    extraHTTPHeaders: { authorization: `Bearer ${token}` },
  });
  expect((await api.get('/api/bookmarks')).status()).toBe(200);
  expect(
    (await api.post('/api/bookmarks', { data: { url: `${FIXTURE_ORIGIN}/x` } })).status(),
  ).toBe(403);

  // The same token works for AI assistants over MCP (read-only: only the reading tools).
  await section.getByText('Connect AI assistants (MCP)').click();
  await expect(section.getByText(/\/api\/mcp$/).first()).toBeVisible();
  const mcp = await api.post('/api/mcp', {
    data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
  });
  const tools = ((await mcp.json()) as { result: { tools: { name: string }[] } }).result.tools;
  expect(tools.map((tool) => tool.name)).toContain('search_bookmarks');
  expect(tools.map((tool) => tool.name)).not.toContain('add_bookmark');

  // Floccus downloads the bookmarks as XBEL over WebDAV with the same token.
  const dav = await api.get('/dav/bookmarks.xbel', {
    headers: { authorization: `Basic ${Buffer.from(`floccus:${token}`).toString('base64')}` },
  });
  expect(dav.status()).toBe(200);
  expect(await dav.text()).toContain('<xbel version="1.0">');

  await section.getByRole('button', { name: 'Revoke: E2E script' }).click();
  await section.getByRole('alert').getByRole('button', { name: 'Revoke' }).click();
  await expect(section.getByText(/E2E script/)).toHaveCount(0);
  expect((await api.get('/api/bookmarks')).status()).toBe(401);
  await api.dispose();
});

test('an e-reader browses the OPDS catalog with a read token (ADR 0103)', async ({
  page,
  playwright,
}) => {
  await page.goto('/settings?section=security');
  const section = page.getByRole('region', { name: 'API tokens' });
  await section.getByText('Read on an e-reader (OPDS)').click();
  await expect(section.getByText(/\/opds$/)).toBeVisible();
  await section.getByRole('button', { name: 'Create a token for the e-reader' }).click();
  const token = await section.getByLabel('New token').inputValue();
  expect(token).toMatch(/^hort_/);
  await expectNoA11yViolations(page);
  await section.getByRole('button', { name: 'Done' }).click();
  // A read-only token named after the e-reader.
  await expect(
    section
      .getByRole('listitem')
      .filter({ hasText: /^E-reader/ })
      .filter({ hasText: 'Read only' }),
  ).toBeVisible();

  const reader = await playwright.request.newContext({ baseURL: new URL(page.url()).origin });
  expect((await reader.get('/opds')).status()).toBe(401);
  const catalog = await reader.get('/opds', {
    headers: { authorization: `Basic ${Buffer.from(`koreader:${token}`).toString('base64')}` },
  });
  expect(catalog.status()).toBe(200);
  expect(catalog.headers()['content-type']).toContain('profile=opds-catalog');
  expect(await catalog.text()).toContain('/opds/recent');
  await reader.dispose();
});
