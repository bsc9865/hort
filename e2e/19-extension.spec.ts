import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type BrowserContext } from '@playwright/test';
import {
  ADMIN,
  FIXTURE_ORIGIN,
  ensureAdmin,
  expect,
  expectNoA11yViolations,
  login,
  test,
} from './fixtures.js';

/** Built by `pnpm --filter @hort/extension build:e2e` (part of `pnpm test:e2e`). */
const EXTENSION_DIR = realpathSync(
  resolve(import.meta.dirname, '../apps/extension/.output/e2e/chrome-mv3'),
);

/** Chrome derives an unpacked extension's id from its path: sha256, first 32 hex digits as a–p. */
const extensionId = createHash('sha256')
  .update(EXTENSION_DIR)
  .digest('hex')
  .slice(0, 32)
  .replace(/[0-9a-f]/g, (digit) => String.fromCharCode(97 + Number.parseInt(digit, 16)));

let context: BrowserContext;

test.beforeAll(async () => {
  // Extensions need the full Chromium (the headless shell cannot load them).
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`],
  });
});

test.afterAll(async () => {
  await context.close();
});

test('extension connects with a token and saves the current page', async ({
  page,
  request,
  baseURL,
}) => {
  await ensureAdmin(request);
  await login(page);
  const created = await page.request.post('/api/tokens', { data: { name: 'E2E extension' } });
  const { token } = (await created.json()) as { token: string };

  // Options page: connect to this server.
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.getByLabel('Address of your Hort').fill(baseURL ?? '');
  await options.getByLabel('API token').fill(token);
  await options.getByRole('button', { name: 'Save and test' }).click();
  await expect(options.getByText('Connected as admin@example.org.')).toBeVisible();
  await expectNoA11yViolations(options);

  // Popup, opened as a page; the "current tab" is the fixture article.
  const popup = await context.newPage();
  await popup.addInitScript((url) => {
    const tabs = (globalThis as unknown as { chrome: { tabs: { query: unknown } } }).chrome.tabs;
    tabs.query = () => Promise.resolve([{ url, title: 'Extension Target' }]);
  }, `${FIXTURE_ORIGIN}/article?extension=1`);
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.getByLabel('Title')).toHaveValue('Extension Target');
  await popup.getByLabel('Tags').fill('from-extension');
  await popup.getByLabel('Tags').press('Enter');
  await popup.getByLabel('Note').fill('Saved by the extension');
  await expectNoA11yViolations(popup);
  await popup.getByLabel('Note').press('Control+Enter');
  await expect(popup.getByText('Saved.')).toBeVisible();

  const lookup = await page.request.get(
    `/api/bookmarks/lookup?url=${encodeURIComponent(`${FIXTURE_ORIGIN}/article?extension=1`)}`,
  );
  const { bookmark } = (await lookup.json()) as {
    bookmark: { title: string; tags: string[]; note: string; source: string } | null;
  };
  expect(bookmark).toMatchObject({
    title: 'Extension Target',
    tags: ['from-extension'],
    note: 'Saved by the extension',
    source: 'extension',
  });

  // Opening it again recognizes the saved page.
  const again = await context.newPage();
  await again.addInitScript((url) => {
    const tabs = (globalThis as unknown as { chrome: { tabs: { query: unknown } } }).chrome.tabs;
    tabs.query = () => Promise.resolve([{ url, title: 'Extension Target' }]);
  }, `${FIXTURE_ORIGIN}/article?extension=1`);
  await again.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(again.getByText(/Already saved on/)).toBeVisible();
  await expect(again.getByRole('button', { name: 'Update' })).toBeVisible();
});

test('extension saves all tabs of a window into a new collection', async ({ page, request }) => {
  await ensureAdmin(request);
  await login(page);
  const known = `${FIXTURE_ORIGIN}/article?tabs=known`;
  await page.request.post('/api/bookmarks', { data: { url: known, title: 'Known tab' } });

  // The connection from the first test is still stored in this browser profile.
  const popup = await context.newPage();
  await popup.addInitScript(
    ({ origin, knownUrl }) => {
      const tabs = (globalThis as unknown as { chrome: { tabs: { query: unknown } } }).chrome.tabs;
      const all = [
        { url: `${origin}/article?tabs=1`, title: 'Tab One' },
        { url: knownUrl, title: 'Known tab' },
        { url: 'chrome://extensions', title: 'Extensions' },
        { url: `${origin}/recipe?tabs=2`, title: 'Tab Two' },
      ];
      tabs.query = (query: { active?: boolean }) =>
        Promise.resolve(query.active ? [{ url: 'chrome://newtab', title: 'New tab' }] : all);
    },
    { origin: FIXTURE_ORIGIN, knownUrl: known },
  );
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  // The current tab cannot be saved, but all tabs can.
  await expect(popup.getByText(/This page can’t be saved/)).toBeVisible();
  await popup.getByRole('button', { name: 'Save all tabs of this window' }).click();

  const list = popup.getByRole('list', { name: 'Tabs to save' });
  await expect(list.getByRole('checkbox')).toHaveCount(3);
  await expect(list.getByRole('checkbox', { name: /Known tab/ })).not.toBeChecked();
  await expect(list.getByText('already saved')).toBeVisible();
  await popup.getByLabel('Name of the new collection').fill('E2E window');
  await popup.getByLabel('Tags').fill('session');
  await popup.getByLabel('Tags').press('Enter');
  await expectNoA11yViolations(popup);
  await popup.getByRole('button', { name: 'Save 2 tabs' }).click();
  await expect(popup.getByText('2 tabs saved.')).toBeVisible();

  const collections = (await (await page.request.get('/api/collections')).json()) as {
    items: { id: string; name: string; bookmarkCount: number }[];
  };
  const created = collections.items.find((item) => item.name === 'E2E window');
  expect(created?.bookmarkCount).toBe(2);
  const one = (await (
    await page.request.get(
      `/api/bookmarks/lookup?url=${encodeURIComponent(`${FIXTURE_ORIGIN}/article?tabs=1`)}`,
    )
  ).json()) as { bookmark: { title: string; tags: string[]; source: string } };
  expect(one.bookmark).toMatchObject({ title: 'Tab One', tags: ['session'], source: 'extension' });
});

test('extension opens a saved collection as tabs of a new window', async ({ page, request }) => {
  await ensureAdmin(request);
  await login(page);
  const name = `Session ${String(Date.now())}`;
  await page.request.post('/api/bookmarks/batch', {
    data: {
      items: [
        { url: `${FIXTURE_ORIGIN}/article?session=a`, title: 'Session A' },
        { url: `${FIXTURE_ORIGIN}/recipe?session=b`, title: 'Session B' },
      ],
      newCollectionName: name,
      skipDuplicates: false,
    },
  });
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.getByRole('button', { name: 'Open a collection as tabs' }).click();
  await popup.getByLabel('Collection').selectOption({ label: `${name} (2)` });
  await expectNoA11yViolations(popup);
  const opened = context.waitForEvent('page', (candidate) => candidate.url().includes('session='));
  await popup.getByRole('button', { name: 'Open in a new window' }).click();
  await opened;
  await expect
    .poll(() => context.pages().filter((p) => p.url().includes('session=')).length)
    .toBe(2);
});

test('extension syncs a browser bookmarks folder with a collection both ways', async ({
  page,
  request,
}) => {
  await ensureAdmin(request);
  await login(page);
  const name = `Synced ${String(Date.now())}`;
  const { id: collectionId } = (await (
    await page.request.post('/api/collections', { data: { name } })
  ).json()) as { id: string };
  await page.request.post('/api/bookmarks', {
    data: {
      url: `${FIXTURE_ORIGIN}/article?sync=from-hort`,
      title: 'From Hort',
      collectionIds: [collectionId],
    },
  });

  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  const section = options.getByRole('region', { name: 'Sync with browser bookmarks' });
  await section.getByLabel('Collection').selectOption({ label: name });
  await section.getByRole('button', { name: 'Turn sync on' }).click();
  await expect(section.getByText(/1 to the browser/)).toBeVisible();
  await expectNoA11yViolations(options);

  // Hort → browser: the bookmark is in the new folder.
  const folderUrls = () =>
    options.evaluate(async (folder) => {
      const chromeApi = (
        globalThis as unknown as {
          chrome: {
            bookmarks: {
              search: (q: { title: string }) => Promise<{ id: string }[]>;
              getChildren: (id: string) => Promise<{ url?: string }[]>;
            };
          };
        }
      ).chrome;
      const [found] = await chromeApi.bookmarks.search({ title: folder });
      return found ? (await chromeApi.bookmarks.getChildren(found.id)).map((c) => c.url) : [];
    }, `Hort: ${name}`);
  expect(await folderUrls()).toEqual([`${FIXTURE_ORIGIN}/article?sync=from-hort`]);

  // Browser → Hort: a bookmark added to the folder joins the collection.
  await options.evaluate(
    async ({ folder, url }) => {
      const chromeApi = (
        globalThis as unknown as {
          chrome: {
            bookmarks: {
              search: (q: { title: string }) => Promise<{ id: string }[]>;
              create: (b: { parentId: string; url: string; title: string }) => Promise<unknown>;
            };
          };
        }
      ).chrome;
      const [found] = await chromeApi.bookmarks.search({ title: folder });
      if (found)
        await chromeApi.bookmarks.create({ parentId: found.id, url, title: 'From browser' });
    },
    { folder: `Hort: ${name}`, url: `${FIXTURE_ORIGIN}/article?sync=from-browser` },
  );
  await section.getByRole('button', { name: 'Sync now' }).click();
  await expect(section.getByText(/1 to Hort/)).toBeVisible();
  const list = (await (
    await page.request.get(`/api/bookmarks?collectionId=${collectionId}`)
  ).json()) as { items: { title: string }[] };
  expect(list.items.map((b) => b.title).sort()).toEqual(['From Hort', 'From browser']);
  await section.getByRole('button', { name: 'Stop syncing' }).click();
  await expect(section.getByRole('button', { name: 'Turn sync on' })).toBeVisible();
});

test('extension highlights text on the live page and saves it to the bookmark', async ({
  page,
  request,
}) => {
  await ensureAdmin(request);
  await login(page);
  const url = `${FIXTURE_ORIGIN}/long-read?live=${String(Date.now())}`;
  const article = await context.newPage();
  await article.goto(url);

  // What the popup's "Highlight on this page" does for the active tab.
  const extension = await context.newPage();
  await extension.goto(`chrome-extension://${extensionId}/options.html`);
  await extension.evaluate(async (pageUrl) => {
    const chromeApi = (
      globalThis as unknown as {
        chrome: {
          tabs: { query: (q: { url: string }) => Promise<{ id?: number }[]> };
          scripting: {
            executeScript: (o: { target: { tabId: number }; files: string[] }) => Promise<unknown>;
          };
        };
      }
    ).chrome;
    const [tab] = await chromeApi.tabs.query({ url: pageUrl });
    if (tab?.id !== undefined) {
      await chromeApi.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['/highlighter.js'],
      });
    }
  }, url);

  // Select a sentence and use the floating button.
  await article.bringToFront();
  // Paragraph 3 belongs to the reader highlights test; this one uses another.
  const paragraph = article.getByText(/^Paragraph 17:/);
  await paragraph.selectText();
  await paragraph.dispatchEvent('mouseup');
  await article.getByRole('button', { name: 'Highlight in Hort' }).click();
  await expect(article.locator('mark')).toHaveCount(1);

  // Saved: the page became a bookmark with the highlight.
  await expect
    .poll(async () => {
      const lookup = (await (
        await page.request.get(`/api/bookmarks/lookup?url=${encodeURIComponent(url)}`)
      ).json()) as { bookmark: { id: string } | null };
      if (!lookup.bookmark) return [];
      const list = (await (
        await page.request.get(`/api/bookmarks/${lookup.bookmark.id}/highlights`)
      ).json()) as { items: { text: string }[] };
      return list.items.map((h) => h.text);
    })
    .toEqual([expect.stringMatching(/^Paragraph 17: archived pages stay readable/)]);
});

test('extension quick find and address-bar keyword find saved bookmarks', async ({
  page,
  request,
}) => {
  await ensureAdmin(request);
  await login(page);
  await page.request.post('/api/bookmarks', {
    data: { url: `${FIXTURE_ORIGIN}/article?quickfind=1`, title: 'Quickfind target page' },
  });

  // The manifest registers the keyword and the hotkey; the background worker is running.
  const quick = await context.newPage();
  await quick.goto(`chrome-extension://${extensionId}/quickfind.html`);
  const manifest = await quick.evaluate(() =>
    (
      globalThis as unknown as {
        chrome: {
          runtime: {
            getManifest: () => {
              omnibox?: { keyword: string };
              commands?: Record<string, { suggested_key?: unknown }>;
            };
          };
        };
      }
    ).chrome.runtime.getManifest(),
  );
  expect(manifest.omnibox).toEqual({ keyword: 'hort' });
  expect(manifest.commands?.['quick-find']?.suggested_key).toEqual({ default: 'Alt+Shift+F' });
  expect(context.serviceWorkers().some((w) => w.url().includes(extensionId))).toBe(true);

  // Quick find (connection from the first test): type, arrow keys, Enter opens a new tab.
  const box = quick.getByRole('combobox', { name: 'Search bookmarks' });
  await expect(box).toBeFocused();
  await box.fill('quickfind target');
  await expect(quick.getByRole('option', { name: /Quickfind target page/ })).toBeVisible();
  await expectNoA11yViolations(quick);
  const opened = context.waitForEvent('page');
  const closed = quick.waitForEvent('close');
  // Enter opens the bookmark and closes the quick-find window (which ends the key press).
  await quick.keyboard.press('Enter').catch((error: unknown) => {
    if (!quick.isClosed()) throw error;
  });
  const target = await opened;
  await closed;
  await expect(target).toHaveURL(`${FIXTURE_ORIGIN}/article?quickfind=1`);
  await target.close();
});

test('extension connects with one click through Hort (ADR 0102)', async ({ request, baseURL }) => {
  await ensureAdmin(request);
  const server = baseURL ?? '';
  // Sign in inside the extension's browser, where the confirmation page opens.
  const hort = await context.newPage();
  await hort.goto(`${server}/login`);
  await hort.getByLabel('Email').fill(ADMIN.email);
  await hort.getByLabel('Password').fill(ADMIN.password);
  await hort.getByRole('button', { name: 'Sign in' }).click();
  await expect(hort.getByRole('heading', { name: 'Cockpit', exact: true })).toBeVisible();

  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.getByLabel('Address of your Hort').fill(server);
  await expectNoA11yViolations(options);
  const opened = context.waitForEvent('page');
  await options.getByRole('button', { name: 'Connect with Hort' }).click();
  await expect(options.getByText(/Confirm the connection in the Hort tab/)).toBeVisible();

  const confirm = await opened;
  await expect(
    confirm.getByRole('heading', { name: 'Connect the browser extension' }),
  ).toBeVisible();
  await expect(confirm.getByText(/“Browser extension \(Chrome\)” wants to sign in/)).toBeVisible();
  await expectNoA11yViolations(confirm);
  const closed = confirm.waitForEvent('close');
  await confirm.getByRole('button', { name: 'Connect', exact: true }).click();
  // The extension reads the code, gets its token and closes the tab.
  await closed;
  await expect(options.getByText('Connected as admin@example.org.')).toBeVisible();

  const tokens = (await (await hort.request.get(`${server}/api/tokens`)).json()) as {
    items: { name: string; scope: string }[];
  };
  expect(tokens.items).toContainEqual(
    expect.objectContaining({ name: 'Browser extension (Chrome)', scope: 'write' }),
  );
  await options.close();
  await hort.close();
});
