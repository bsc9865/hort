import { devices, type Page } from '@playwright/test';
import {
  FIXTURE_ORIGIN,
  ensureAdmin,
  expect,
  expectNoA11yViolations,
  login,
  test,
} from './fixtures.js';

test.beforeEach(async ({ request }) => {
  await ensureAdmin(request);
});

test.describe('phone layout', () => {
  // Chromium with a phone viewport, touch and user agent (Pixel 7).
  const { defaultBrowserType: _browser, ...pixel } = devices['Pixel 7'];
  test.use(pixel);

  test('long titles, paths and names never widen the page', async ({ page }) => {
    await login(page);
    const create = async (name: string, parentId?: string) =>
      (
        (await (
          await page.request.post('/api/collections', { data: { name, parentId } })
        ).json()) as {
          id: string;
        }
      ).id;
    const top = await create('Subscriptions of a long name');
    const deep = await create('Communication and conversations', await create('Misc', top));
    const word = 'N'.repeat(90);
    // A title long enough to be cut off, a tag and an unused tag and collection without spaces.
    const title = `Wide ${'very long title '.repeat(8)}end`;
    await page.request.post('/api/bookmarks', {
      data: {
        url: `${FIXTURE_ORIGIN}/article?wide=1`,
        title,
        collectionIds: [deep],
        tags: [`tag${'x'.repeat(90)}`],
      },
    });
    await page.request.post('/api/tags', { data: { name: `unused${'y'.repeat(90)}` } });
    await create(word);
    const fits = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      );
    const pages: [string, RegExp][] = [
      [`/library?collection=${deep}`, /^Wide very long/],
      ['/library', /^Wide very long/],
      ['/tags', /^tagxxxx/],
      ['/tidy', /^#unusedyyyy|NNNN/],
    ];
    for (const [path, content] of pages) {
      await page.goto(path);
      await expect(page.getByText(content).first()).toBeVisible();
      expect(await fits(), path).toBe(true);
    }
  });

  test('bottom navigation, collection panel and collapsible filters', async ({ page }) => {
    await login(page);
    const bottom = page.getByRole('navigation', { name: 'Main navigation' });
    await expect(bottom.getByRole('button', { name: 'Add' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
    await expectNoA11yViolations(page);

    const res = await page.request.post('/api/collections', { data: { name: 'Phone Box' } });
    const { id } = (await res.json()) as { id: string };
    await page.request.post('/api/bookmarks', {
      data: { url: `${FIXTURE_ORIGIN}/article?phone=1`, title: 'Phone Item', collectionIds: [id] },
    });

    await bottom.getByRole('link', { name: 'Library' }).click();
    await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
    // The tree is not in the way: it opens as a panel.
    await expect(page.getByRole('complementary')).toBeHidden();
    await page.getByRole('button', { name: 'Collection: All bookmarks' }).click();
    const panel = page.getByRole('dialog', { name: 'Collections' });
    await expectNoA11yViolations(page);
    await panel.getByRole('link', { name: /^Phone Box/ }).click();
    await expect(panel).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Phone Box', level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Phone Item/ })).toBeVisible();

    const toggle = page.getByRole('button', { name: 'Filters' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('region', { name: 'Filters' })).toBeHidden();
    await toggle.click();
    await page.getByRole('region', { name: 'Filters' }).getByLabel('Pinned only').check();
    await expect(page.getByRole('button', { name: 'Filters (1 active)' })).toBeVisible();

    // Add opens a full-screen dialog whose Save button is always on screen.
    await bottom.getByRole('button', { name: 'Add' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add bookmark' });
    await expect(dialog.getByRole('button', { name: 'Save' })).toBeInViewport();
    await expectNoA11yViolations(page);
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    // Phones: the settings open with the list of categories; signing out is under Account.
    await bottom.getByRole('link', { name: 'Settings' }).click();
    await page.getByRole('link', { name: /^Account/ }).click();
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await expect(page.getByRole('link', { name: '← All settings' })).toBeVisible();
  });
});

test('installable: manifest, icons and share target', async ({ request }) => {
  const res = await request.get('/manifest.webmanifest');
  expect(res.headers()['content-type']).toContain('application/manifest+json');
  const manifest = (await res.json()) as {
    display: string;
    icons: { src: string; purpose: string }[];
    share_target: { action: string };
  };
  expect(manifest.display).toBe('standalone');
  expect(manifest.icons.map((icon) => icon.purpose)).toContain('maskable');
  for (const icon of manifest.icons) expect((await request.get(icon.src)).status()).toBe(200);
  expect(manifest.share_target.action).toBe('/save');
});

test('a shared text with a link opens the save form', async ({ page }) => {
  await login(page);
  await page.goto(`/save?text=${encodeURIComponent(`Look at this ${FIXTURE_ORIGIN}/recipe`)}`);
  await expect(page.getByLabel('Address (URL)')).toHaveValue(`${FIXTURE_ORIGIN}/recipe`);
  await expect(page.getByLabel('Title')).toHaveValue('Look at this');
});

test('works offline: banner while running, app shell on reload', async ({
  page,
  context,
  consoleGuard,
}) => {
  // Requests fail while offline; the browser and the router's error boundary log them.
  consoleGuard.allow(/ERR_INTERNET_DISCONNECTED|Failed to fetch|net::ERR|ApiRequestError: NETWORK/);
  await login(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // The shell is cached once the worker controls the page.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Cockpit', exact: true })).toBeVisible();

  await context.setOffline(true);
  await expect(page.getByText(/You are offline/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Cockpit', exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Hort can’t reach the server' })).toBeVisible();
  await expect(page.getByText(/You are offline/)).toBeVisible();
  await expectNoA11yViolations(page);

  // Back online, the page carries on by itself, without "Try again".
  await context.setOffline(false);
  await expect(page.getByRole('heading', { name: 'Cockpit', exact: true })).toBeVisible();
});

test.describe('no sideways scrolling on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('the main pages fit the screen width', async ({ page, request }) => {
    await ensureAdmin(request);
    await login(page);
    for (const path of [
      '/',
      '/library',
      '/library?view=catalog',
      '/library?view=trash',
      '/library?q=e2e',
      '/settings',
      '/settings?section=data',
    ]) {
      await expectFits(page, path);
    }
  });

  test('the reader view and the page copy fit too', async ({ page, request, consoleGuard }) => {
    test.setTimeout(150_000);
    // The archived page runs in a sandboxed frame (see 28-archive).
    consoleGuard.allow(/Blocked script execution in '.*\/api\/snapshots\/.*sandboxed/);
    await ensureAdmin(request);
    await login(page);
    const bookmark = (await (
      await page.request.post('/api/bookmarks', {
        data: { url: `${FIXTURE_ORIGIN}/long-read?phone=1` },
      })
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
    for (const path of [`/read/${bookmark.id}`, `/archive/${bookmark.id}`]) {
      await expectFits(page, path);
    }
  });
});

async function expectFits(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  // clientWidth, not innerWidth: a phone zooms out to show wider content, and innerWidth
  // grows along with it, so the check never failed.
  const [scrollWidth, clientWidth] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(scrollWidth, path).toBeLessThanOrEqual(clientWidth);
}
