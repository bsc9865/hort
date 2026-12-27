import type { Page } from '@playwright/test';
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
  const add = (title: string, path: string) =>
    page.request.post('/api/bookmarks', {
      data: {
        url: `${FIXTURE_ORIGIN}/article?search=${path}`,
        title,
        description: `About ${title}`,
      },
    });
  for (const [title, path] of [
    ['Quokka Zoo Guide', 'quokka'],
    ['Quantum Computing Primer', 'quantum'],
    ['Zebra Crossing Rules', 'zebra'],
  ] as const) {
    // The E2E database is shared by all tests: create each bookmark only once.
    const existing = (await (
      await page.request.get(`/api/bookmarks?q=${encodeURIComponent(`"${title}"`)}`)
    ).json()) as { total: number };
    if (existing.total === 0) expect((await add(title, path)).status()).toBe(201);
  }
});

const searchBox = (page: Page) => page.getByRole('searchbox', { name: 'Search bookmarks' });
const results = (page: Page) => page.getByRole('list', { name: 'Search results' });
const item_ = (page: Page) => results(page).getByRole('listitem').first();

test('typing shows ranked, highlighted results and keeps focus', async ({ page }) => {
  await searchBox(page).fill('quok');
  await expect(page).toHaveURL(/\/library\?q=quok$/);
  await expect(page.getByRole('heading', { name: 'Search results' })).toBeVisible();
  // The count; how long the server took is in the tooltip (docs/DESIGN.md).
  const count = page.getByRole('status').filter({ hasText: 'match' });
  await expect(count).toHaveText('1 match');
  await expect(count).toHaveAttribute('title', /^\d+ ms$/);
  // How it was found: in its own title.
  await expect(item_(page).getByText('Title & tags', { exact: true })).toBeVisible();
  const item = results(page).getByRole('listitem').first();
  await expect(item.getByRole('link', { name: /^Quokka Zoo Guide/ })).toBeVisible();
  await expect(item.locator('mark').first()).toHaveText('Quokka');
  await expect(searchBox(page)).toBeFocused();
});

test('the slash key focuses the search and Escape clears it', async ({ page }) => {
  await page.keyboard.press('/');
  await expect(searchBox(page)).toBeFocused();
  await page.keyboard.type('zebra');
  await expect(results(page).getByRole('link', { name: /^Zebra Crossing Rules/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(searchBox(page)).toHaveValue('');
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
});

test('operators and exclusions', async ({ page }) => {
  await searchBox(page).fill('qu -quantum');
  await expect(results(page).getByRole('link', { name: /opens in a new tab/ })).toHaveText([
    /Quokka Zoo Guide/,
  ]);
  await searchBox(page).fill('"crossing rules"');
  await expect(results(page).getByRole('link', { name: /opens in a new tab/ })).toHaveText([
    /Zebra Crossing Rules/,
  ]);
  await searchBox(page).fill('site:127.0.0.1 quantum');
  await expect(results(page).getByRole('link', { name: /opens in a new tab/ })).toHaveText([
    /Quantum Computing Primer/,
  ]);
});

test('a familiar name for a command offers the one Hort knows', async ({ page }) => {
  await searchBox(page).fill('domain:127.0.0.1 quantum');
  const hint = page.getByRole('status').filter({ hasText: 'is not a search command' });
  await expect(hint).toBeVisible();
  await hint.getByRole('button', { name: 'site:127.0.0.1' }).click();
  await expect(searchBox(page)).toHaveValue('site:127.0.0.1 quantum');
  await expect(results(page).getByRole('link', { name: /opens in a new tab/ })).toHaveText([
    /Quantum Computing Primer/,
  ]);
  await expect(hint).toBeHidden();
});

test('no results message and the syntax help', async ({ page }) => {
  await searchBox(page).fill('xylophone-nothing');
  await expect(page.getByText('No bookmarks match “xylophone-nothing”.')).toBeVisible();
  await page.getByText('Search syntax').click();
  await expect(page.getByText('site:github.com (including subdomains)')).toBeVisible();
});

test('a typo offers “Did you mean …?”', async ({ page }) => {
  await searchBox(page).fill('quokkka');
  await expect(page.getByText('No bookmarks match “quokkka”.')).toBeVisible();
  const suggestions = page.getByRole('region', { name: 'Did you mean …?' });
  await expect(suggestions.getByRole('link', { name: /Quokka Zoo Guide/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'search the content of the pages' })).toBeVisible();
});

test('the search is part of the URL (reload, back and forward)', async ({ page }) => {
  await page.goto('/library?q=quantum');
  await expect(searchBox(page)).toHaveValue('quantum');
  await expect(results(page).getByRole('link', { name: /opens in a new tab/ })).toHaveText([
    /Quantum Computing Primer/,
  ]);
  await page.getByRole('link', { name: 'Cockpit', exact: true }).click();
  await expect(searchBox(page)).toHaveValue('');
  await page.goBack();
  await expect(searchBox(page)).toHaveValue('quantum');
});

test('search results are accessible', async ({ page }) => {
  await page.goto('/library?q=zoo');
  await expect(results(page)).toBeVisible();
  await page.getByText('Search syntax').click();
  await expectNoA11yViolations(page);
});

test('search modes narrow where the words are looked for', async ({ page }) => {
  await searchBox(page).fill('quokka');
  const modes = page.getByRole('group', { name: 'Search in' });
  await expect(modes.getByRole('button', { name: 'Everything' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(results(page).getByRole('link', { name: /^Quokka Zoo Guide/ })).toBeVisible();

  // The word is in the title, not in an archived page.
  await modes.getByRole('button', { name: 'Full text' }).click();
  await expect(page).toHaveURL(/mode=content/);
  await expect(page.getByText('No bookmarks match “quokka”.')).toBeVisible();
  await expectNoA11yViolations(page);

  await modes.getByRole('button', { name: 'Title & tags' }).click();
  await expect(results(page).getByRole('link', { name: /^Quokka Zoo Guide/ })).toBeVisible();
  await modes.getByRole('button', { name: 'Everything' }).click();
  await expect(page).not.toHaveURL(/mode=/);
});

test('the search also lists matching collections and tags', async ({ page }) => {
  await page.request.post('/api/collections', { data: { name: 'Wombat Club' } });
  await page.request.post('/api/bookmarks', {
    data: {
      url: `${FIXTURE_ORIGIN}/article?wombat=1`,
      title: 'Burrow notes',
      tags: ['wombatfacts'],
    },
  });
  await page.goto(`/library?q=wombat`);
  const also = page.getByRole('region', { name: 'Also found' });
  await expect(also.getByRole('link', { name: 'Wombat Club' })).toBeVisible();
  await expect(also.getByRole('link', { name: '#wombatfacts' })).toBeVisible();
  await expectNoA11yViolations(page);
  await also.getByRole('link', { name: 'Wombat Club' }).click();
  await expect(page.getByRole('heading', { name: 'Wombat Club', level: 1 })).toBeVisible();
});
