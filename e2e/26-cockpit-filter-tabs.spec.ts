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

test('quick filter narrows the cockpit; many tabs get an "All tabs" menu', async ({ page }) => {
  const post = async (path: string, data: Record<string, unknown>) =>
    (await (await page.request.post(path, { data })).json()) as { id: string };
  const tabA = await post('/api/dashboard/tabs', { name: 'Filter Alpha' });
  const tabB = await post('/api/dashboard/tabs', { name: 'Filter Beta' });
  const news = await post('/api/dashboard/groups', { tabId: tabA.id, name: 'Nachrichten' });
  const tools = await post('/api/dashboard/groups', { tabId: tabA.id, name: 'Werkzeuge' });
  const other = await post('/api/dashboard/groups', { tabId: tabB.id, name: 'Elsewhere' });
  const link = (groupId: string, title: string, path: string) =>
    post('/api/dashboard/items', { groupId, title, url: `${FIXTURE_ORIGIN}${path}` });
  await link(news.id, 'Zeitung Café', '/article?filter=1');
  await link(news.id, 'Radio Funk', '/article?filter=2');
  await link(tools.id, 'Kalender', '/recipe?filter=3');
  await link(other.id, 'Café Nebenan', '/article?filter=4');

  await page.goto(`/?tab=${tabA.id}`);
  await expect(page.getByRole('heading', { name: 'Cockpit', level: 1 })).toBeVisible();
  const panel = page.getByRole('tabpanel');

  // F focuses the filter (it appears once the cockpit has loaded); accents do not matter.
  const filter = page.getByRole('searchbox', { name: 'Filter links' });
  await expect(filter).toBeVisible();
  await page.keyboard.press('f');
  await expect(filter).toBeFocused();
  await filter.fill('cafe');
  await expect(page.getByRole('status').filter({ hasText: 'in this tab' })).toHaveText(
    '1 link in this tab · 1 more in other tabs',
  );
  await expect(panel.getByRole('link', { name: /Zeitung Café/ })).toBeVisible();
  await expect(panel.getByRole('link', { name: /Radio Funk/ })).toBeHidden();
  await expect(panel.getByRole('heading', { name: 'Werkzeuge' })).toBeHidden();
  await expect(page.getByRole('tab', { name: /^Filter Beta\W+1 match$/ })).toBeVisible();
  await expectNoA11yViolations(page);

  // Enter opens the first match in a new tab.
  const popup = page.waitForEvent('popup');
  await filter.press('Enter');
  await (await popup).close();

  // Nothing here, but in another tab: offer to jump there.
  await filter.fill('nebenan');
  await expect(page.getByText('No links match in this tab.')).toBeVisible();
  await page.getByRole('button', { name: 'Show Filter Beta (1)' }).click();
  await expect(page.getByRole('tab', { name: /^Filter Beta/, selected: true })).toBeVisible();
  await expect(panel.getByRole('link', { name: /Café Nebenan/ })).toBeVisible();

  // Escape clears the filter.
  await filter.press('Escape');
  await expect(filter).toHaveValue('');
  await expect(page.getByRole('tab', { name: 'Filter Beta', exact: true })).toBeVisible();

  // Enough tabs to overflow one row: the "All tabs" menu lists and finds them.
  for (let index = 1; index <= 14; index++) {
    await post('/api/dashboard/tabs', { name: `Overflow tab number ${String(index)}` });
  }
  await page.reload();
  const allTabs = page.getByRole('button', { name: /^All tabs \(\d+\)/ });
  await allTabs.click();
  await expect(allTabs).toHaveAttribute('aria-expanded', 'true');
  const search = page.getByRole('searchbox', { name: 'Find tab' });
  await expect(search).toBeFocused();
  await expectNoA11yViolations(page);
  await search.fill('number 14');
  await search.press('Enter');
  const chosen = page.getByRole('tab', { name: 'Overflow tab number 14', selected: true });
  await expect(chosen).toBeInViewport();
  await expect(chosen).toBeFocused();

  // Escape closes the menu and returns focus to its button.
  await allTabs.click();
  await page.keyboard.press('Escape');
  await expect(allTabs).toHaveAttribute('aria-expanded', 'false');
  await expect(allTabs).toBeFocused();
});
